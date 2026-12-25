#!/usr/bin/env node
/**
 * Scripted security checks of a LOCAL ProMarket stack (SEC-2, docs/security/dast-2026-12.md): the hand tests a
 * scanner cannot do because they need two accounts of each kind and knowledge of the domain.
 *
 *   headers      the API's and both apps' hardening headers
 *   jwt          tampered tokens (alg none, swapped subject, HS256 with the key id, stripped signature, expired, jku)
 *   idor         two customers (דנה, יוסי) and two businesses (אבי, רונית) reaching for each other's data; a
 *                non-operator on the operator routes
 *   rate-limits  public reads (120 a minute), phone sign-in sends and wrong codes
 *   redirects    the local sign-in page's redirect_uri and logout_uri
 *   uploads      a non-picture, a wrong type, an oversized declaration, a file over the signed size, another
 *                business's picture slot
 *   errors       malformed and wrongly typed bodies, unknown routes: no stack trace, no exception name
 *
 *   node tools/security/dast-checks.mjs [--api http://localhost:5080] [--client http://localhost:5174]
 *        [--admin http://localhost:5173] [--only idor,jwt]
 *
 * Needs `pnpm dev:all` (demo accounts and demo activity). Local only: it signs in through the local sign-in page and
 * uses up the rate-limit windows of the caller's address. Prints one line per check, no tokens or bodies; exit 1 when
 * any check fails.
 */
import { createHmac } from "node:crypto";
import { demo, tokenFor } from "../local/seed-demo-activity.mjs";

const argv = process.argv.slice(2);
const option = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const api = option("--api", process.env.PROMARKET_API_URL ?? "http://localhost:5080").replace(/\/+$/, "");
const client = option("--client", "http://localhost:5174").replace(/\/+$/, "");
const admin = option("--admin", "http://localhost:5173").replace(/\/+$/, "");
const only = option("--only", null)?.split(",");

for (const url of [api, client, admin]) {
  const host = new URL(url).hostname;
  if (!(host === "localhost" || host === "127.0.0.1" || host.endsWith(".localhost"))) {
    console.error(`Refusing to test ${url}: this script is for a local stack only.`);
    process.exit(2);
  }
}

const results = [];
function check(group, name, ok, detail = "") {
  results.push({ group, name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${group.padEnd(11)} ${name}${detail ? `  (${detail})` : ""}`);
}

async function call(token, method, path, body, headers = {}) {
  const response = await fetch(`${api}${path}`, {
    method,
    redirect: "manual",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // not JSON
  }
  return { status: response.status, json, text, headers: response.headers };
}

const tokens = {};
for (const [name, subject, clientId] of [
  ["dana", demo.customer],
  ["yossi", demo.customer2],
  ["avi", demo.pro],
  ["ronit", demo.pro2],
  ["operator", demo.operator, "local-operator-web"],
  // The demo operator signed in to the console (the customer pool's stand-in): never an operator (OPS-1).
  ["operatorInConsole", demo.operator, "local-admin-web"],
]) {
  tokens[name] = await tokenFor(api, subject, clientId);
}
const avi = demo.business.id;
const ronit = demo.business2.id;
const enabled = (group) => !only || only.includes(group);

// --- headers ------------------------------------------------------------------------------------------------------
if (enabled("headers")) {
  const health = await call(null, "GET", "/api/v1/health");
  for (const [header, value] of [
    ["x-content-type-options", "nosniff"],
    ["x-frame-options", "DENY"],
    ["referrer-policy", "no-referrer"],
  ]) {
    check("headers", `API ${header}`, health.headers.get(header) === value, health.headers.get(header) ?? "missing");
  }
  check(
    "headers",
    "API content-security-policy",
    (health.headers.get("content-security-policy") ?? "").includes("default-src 'none'"),
  );
  check("headers", "API sends no Server header", !health.headers.has("server"), health.headers.get("server") ?? "");
  for (const [name, origin] of [
    ["client-web", client],
    ["admin-web", admin],
  ]) {
    const page = await fetch(`${origin}/`).catch(() => null);
    if (!page) {
      check("headers", `${name} answers`, false, "not running");
      continue;
    }
    check(
      "headers",
      `${name} x-frame-options`,
      page.headers.get("x-frame-options") === "DENY",
      page.headers.get("x-frame-options") ?? "missing",
    );
    check("headers", `${name} x-content-type-options`, page.headers.get("x-content-type-options") === "nosniff");
    check(
      "headers",
      `${name} cross-origin-opener-policy`,
      page.headers.get("cross-origin-opener-policy") === "same-origin",
    );
  }
}

// --- jwt ----------------------------------------------------------------------------------------------------------
if (enabled("jwt")) {
  const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const [h, p, s] = tokens.dana.split(".");
  const header = JSON.parse(Buffer.from(h, "base64url").toString());
  const payload = JSON.parse(Buffer.from(p, "base64url").toString());
  const now = Math.floor(Date.now() / 1000);
  const hs256 = () => {
    const hh = b64({ alg: "HS256", kid: header.kid, typ: "JWT" });
    const pp = b64({ ...payload, sub: demo.pro });
    return `${hh}.${pp}.${createHmac("sha256", String(header.kid)).update(`${hh}.${pp}`).digest("base64url")}`;
  };
  const cases = {
    "alg none": `${b64({ alg: "none", typ: "JWT" })}.${p}.`,
    "alg none, other subject": `${b64({ alg: "none", typ: "JWT" })}.${b64({ ...payload, sub: demo.pro })}.`,
    "other subject, original signature": `${h}.${b64({ ...payload, sub: demo.pro })}.${s}`,
    "HS256 keyed with the key id": hs256(),
    "stripped signature": `${h}.${p}.`,
    expired: `${h}.${b64({ ...payload, exp: now - 3600 })}.${s}`,
    "jku header to another host": `${b64({ ...header, jku: "http://jwks.invalid/keys" })}.${p}.${s}`,
    "id token use": `${h}.${b64({ ...payload, token_use: "id" })}.${s}`,
  };
  check("jwt", "the untouched token works", (await call(tokens.dana, "GET", "/api/v1/me")).status === 200);
  for (const [name, token] of Object.entries(cases)) {
    for (const headerName of ["Authorization", "X-ProMarket-Authorization"]) {
      const response = await call(null, "GET", "/api/v1/me", undefined, { [headerName]: `Bearer ${token}` });
      check("jwt", `${name} in ${headerName} is refused`, response.status === 401, String(response.status));
    }
  }
}

// --- idor ---------------------------------------------------------------------------------------------------------
if (enabled("idor")) {
  const mine = await call(tokens.dana, "GET", "/api/v1/me/inquiries");
  const inquiry = mine.json?.items?.[0]?.id;
  check("idor", "דנה has a demo inquiry to aim at", Boolean(inquiry));
  if (inquiry) {
    for (const [method, path, body] of [
      ["GET", `/api/v1/me/inquiries/${inquiry}`],
      ["POST", `/api/v1/me/inquiries/${inquiry}/messages`, { body: "idor probe" }],
      ["POST", `/api/v1/me/inquiries/${inquiry}/read`],
      ["POST", `/api/v1/me/inquiries/${inquiry}/close`],
      ["POST", `/api/v1/me/inquiries/${inquiry}/review-link`],
    ]) {
      const response = await call(tokens.yossi, method, path, body);
      check(
        "idor",
        `יוסי ${method} ${path.replace(inquiry, "<דנה's inquiry>")}`,
        response.status === 404,
        String(response.status),
      );
    }
    for (const [method, path, body] of [
      ["GET", `/api/v1/organizations/${ronit}/inquiries/${inquiry}`],
      ["POST", `/api/v1/organizations/${ronit}/inquiries/${inquiry}/messages`, { body: "idor probe" }],
      ["PUT", `/api/v1/organizations/${ronit}/inquiries/${inquiry}/status`, { status: "closed" }],
    ]) {
      const response = await call(tokens.ronit, method, path, body);
      check(
        "idor",
        `רונית ${method} אבי's inquiry through her own business`,
        response.status === 404,
        String(response.status),
      );
    }
  }
  for (const suffix of [
    "",
    "/business/page",
    "/business/reviews",
    "/business/review-requests",
    "/business/verification",
    "/inquiries",
    "/members",
    "/billing",
    "/audit-events",
    "/business/pictures",
    "/me/notifications",
  ]) {
    const response = await call(tokens.ronit, "GET", `/api/v1/organizations/${avi}${suffix}`);
    check("idor", `רונית GET אבי's business${suffix || " (itself)"}`, response.status === 404, String(response.status));
  }
  for (const [name, token] of [
    ["דנה", tokens.dana],
    ["רונית", tokens.ronit],
  ]) {
    const response = await call(token, "PUT", `/api/v1/organizations/${avi}/business/page`, { about: "idor probe" });
    check("idor", `${name} PUT אבי's business page`, response.status === 404, String(response.status));
  }
  const reviews = await call(tokens.avi, "GET", `/api/v1/organizations/${avi}/business/reviews`);
  const review = reviews.json?.items?.[0]?.id;
  if (review) {
    const reply = await call(tokens.ronit, "POST", `/api/v1/organizations/${ronit}/business/reviews/${review}/reply`, {
      text: "idor probe",
    });
    check("idor", "רונית replies to אבי's review through her own business", reply.status === 404, String(reply.status));
    const report = await call(
      tokens.ronit,
      "POST",
      `/api/v1/organizations/${ronit}/business/reviews/${review}/reports`,
      { reason: "not_a_customer" },
    );
    check("idor", "רונית reports אבי's review as its business", report.status === 404, String(report.status));
  }
  const upload = await call(tokens.ronit, "POST", `/api/v1/organizations/${ronit}/media/uploads`, {
    purpose: "business_picture",
    ownerId: avi,
    contentType: "image/png",
    bytes: 1000,
  });
  check(
    "idor",
    "רונית starts an upload into אבי's picture slot",
    upload.status === 404 || upload.status === 403,
    String(upload.status),
  );
  for (const path of [
    "/api/v1/platform/stats",
    "/api/v1/platform/organizations",
    "/api/v1/platform/marketplace/verifications",
    "/api/v1/platform/marketplace/review-reports",
    "/api/v1/platform/subscriptions",
  ]) {
    const response = await call(tokens.avi, "GET", path);
    check(
      "idor",
      `a business owner on ${path}`,
      response.status === 403 || response.status === 401,
      String(response.status),
    );
  }
  check(
    "idor",
    "the operator's console sign-in does not reach /platform/stats (OPS-1)",
    (await call(tokens.operatorInConsole, "GET", "/api/v1/platform/stats")).status === 401,
  );
  check(
    "idor",
    "the operator's sign-in does not reach the customer routes (OPS-1)",
    (await call(tokens.operator, "POST", "/api/v1/session")).status === 401,
  );
  check(
    "idor",
    "the operator does reach /platform/stats",
    (await call(tokens.operator, "GET", "/api/v1/platform/stats")).status === 200,
  );
}

// --- rate limits --------------------------------------------------------------------------------------------------
if (enabled("rate-limits")) {
  const statuses = await Promise.all(
    Array.from({ length: 125 }, () => call(null, "GET", "/api/v1/public/cities").then((r) => r.status)),
  );
  const limited = statuses.filter((s) => s === 429).length;
  check("rate-limits", "public reads: 429 past 120 a minute", limited > 0, `${limited} of 125 refused`);
  const limitedAnswer = await call(null, "GET", "/api/v1/public/cities");
  check(
    "rate-limits",
    "a 429 says when to come back (Retry-After)",
    limitedAnswer.status !== 429 || limitedAnswer.headers.has("retry-after"),
  );

  const phone = `054${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
  const sends = [];
  for (let i = 0; i < 4; i++) sends.push((await call(null, "POST", "/api/v1/auth/phone/start", { phone })).status);
  check(
    "rate-limits",
    "phone sign-in: a second code to one phone at once is refused",
    sends[0] === 202 && sends.slice(1).every((s) => s === 429),
    sends.join(","),
  );

  const other = `052${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
  const challenge = await call(null, "POST", "/api/v1/auth/phone/start", { phone: other });
  if (challenge.status === 202) {
    const codes = [];
    for (let i = 0; i < 7; i++) {
      const wrong = await call(null, "POST", "/api/v1/auth/phone/verify", {
        challengeId: challenge.json.challengeId,
        code: String(100000 + i),
      });
      codes.push(wrong.json?.code ?? wrong.status);
    }
    check(
      "rate-limits",
      "phone sign-in: wrong codes lock the challenge",
      codes.includes("phone_sign_in.too_many_attempts"),
      codes.at(-1),
    );
  } else {
    check(
      "rate-limits",
      "phone sign-in: a challenge to test wrong codes",
      false,
      `start answered ${challenge.status} (the address's hourly sends may be used up)`,
    );
  }
}

// --- redirects ----------------------------------------------------------------------------------------------------
if (enabled("redirects")) {
  for (const target of [
    "https://evil.example/",
    "//evil.example/",
    "http://localhost.evil.example/",
    "https:evil.example",
  ]) {
    const response = await call(null, "GET", `/local-auth/logout?logout_uri=${encodeURIComponent(target)}`);
    const location = response.headers.get("location") ?? "";
    check("redirects", `logout_uri ${target} stays local`, !location.includes("evil.example"), location);
  }
  const authorize = await call(
    null,
    "GET",
    `/local-auth/oauth2/authorize?client_id=local-client-web&redirect_uri=${encodeURIComponent("https://evil.example/cb")}`,
  );
  check(
    "redirects",
    "sign-in refuses a redirect_uri off localhost",
    authorize.status === 400,
    String(authorize.status),
  );
  const choose = await call(
    null,
    "GET",
    `/local-auth/choose?client_id=local-client-web&user=${demo.customer}&redirect_uri=${encodeURIComponent("https://evil.example/cb")}`,
  );
  check(
    "redirects",
    "no sign-in code is sent to another host",
    choose.status === 400 && !(choose.headers.get("location") ?? "").includes("evil"),
    String(choose.status),
  );
}

// --- uploads ------------------------------------------------------------------------------------------------------
if (enabled("uploads")) {
  const start = (body) =>
    call(tokens.ronit, "POST", `/api/v1/organizations/${ronit}/media/uploads`, {
      purpose: "business_picture",
      ownerId: ronit,
      ...body,
    });
  const svg = await start({ contentType: "image/svg+xml", bytes: 500 });
  check(
    "uploads",
    "an SVG is refused at the start",
    svg.status === 400 && svg.json?.code === "media.type",
    svg.json?.code ?? String(svg.status),
  );
  const html = await start({ contentType: "text/html", bytes: 500 });
  check("uploads", "HTML is refused at the start", html.status === 400, html.json?.code ?? String(html.status));
  const big = await start({ contentType: "image/png", bytes: 9 * 1024 * 1024 });
  check(
    "uploads",
    "a declared 9 MB is refused",
    big.status === 400 && big.json?.code === "media.too_large",
    big.json?.code ?? String(big.status),
  );

  async function upload(ticket, bytes, type) {
    const form = new FormData();
    for (const [k, v] of Object.entries(ticket.uploadForm.fields)) form.append(k, v);
    form.append("file", new Blob([bytes], { type }), "upload.png");
    return fetch(ticket.uploadForm.url, { method: "POST", body: form });
  }
  const polyglot = Buffer.from("<html><script>alert(document.domain)</script></html>".padEnd(600, " "));
  const ticket = await start({ contentType: "image/png", bytes: polyglot.length });
  if (ticket.status === 201) {
    const posted = await upload(ticket.json, polyglot, "image/png");
    const finalize = await call(
      tokens.ronit,
      "POST",
      `/api/v1/organizations/${ronit}/media/uploads/${ticket.json.mediaId}/finalize`,
    );
    check(
      "uploads",
      "HTML posted as a PNG is rejected at finalize",
      posted.ok && finalize.status === 400 && finalize.json?.code === "media.not_an_image",
      `${posted.status}/${finalize.json?.code ?? finalize.status}`,
    );
  } else {
    check("uploads", "a ticket for the HTML-as-PNG test", false, ticket.json?.code ?? String(ticket.status));
  }
  const small = await start({ contentType: "image/png", bytes: 100 });
  if (small.status === 201) {
    const posted = await upload(small.json, Buffer.alloc(small.json.maxBytes + 1024, 1), "image/png");
    check("uploads", "a file over the signed size is refused by the upload", !posted.ok, String(posted.status));
    const tampered = {
      ...small.json,
      uploadForm: {
        ...small.json.uploadForm,
        fields: { ...small.json.uploadForm.fields, "Content-Type": "text/html" },
      },
    };
    const forged = await upload(tampered, Buffer.alloc(50, 1), "text/html");
    check(
      "uploads",
      "a changed Content-Type breaks the upload's signature",
      forged.status === 403,
      String(forged.status),
    );
  } else {
    check("uploads", "a ticket for the size test", false, small.json?.code ?? String(small.status));
  }
}

// --- errors -------------------------------------------------------------------------------------------------------
if (enabled("errors")) {
  const leaks = /Exception| {3}at |StackTrace|Npgsql|System\.|\.cs:line/;
  for (const [name, method, path, body, token] of [
    ["malformed JSON", "POST", "/api/v1/me/inquiries", '{"businessSlug":', tokens.dana],
    ["wrongly typed JSON", "POST", "/api/v1/me/inquiries", '{"businessSlug":1,"tradeId":"x"}', tokens.dana],
    ["anonymous malformed JSON", "POST", "/api/v1/auth/phone/start", '{"phone":[', null],
    ["a quote in a slug", "GET", "/api/v1/public/businesses/demo'%20OR%201=1--", undefined, null],
    ["an unknown route", "GET", "/api/v1/no-such-route", undefined, tokens.dana],
    ["a bad GUID", "GET", "/api/v1/me/inquiries/not-a-guid", undefined, tokens.dana],
  ]) {
    const response = await call(token, method, path, body);
    check(
      "errors",
      `${name}: ${response.status}, no internals`,
      response.status < 500 && !leaks.test(response.text),
      String(response.status),
    );
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
