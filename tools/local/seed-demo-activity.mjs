// Demo activity for a LOCAL stack (docs/local-run/README.md), through the API so every row goes through the real code:
// reviews with a reply and a report, an open review link, a verification request in the operator's queue and, once
// the inquiries feature (M-5) is in the API, inquiries with a short chat. Fictional people only. Needs the API running
// with PROMARKET_LOCAL_SIGN_IN=true and the demo accounts seed (tools/database/seed-local-demo-accounts.sql).
//
//   node tools/local/seed-demo-activity.mjs [apiUrl]      (default http://localhost:5080)
//
// It runs once per database: the state (and the open review link) is kept in .local/demo-state.json.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const statePath = join(process.env.PROMARKET_LOCAL_DIR ?? join(root, ".local"), "demo-state.json");

export const demo = {
  customer: "local-demo-customer",
  customer2: "local-demo-customer-2",
  pro: "local-demo-pro",
  pro2: "local-demo-pro-2",
  operator: "local-demo-operator",
  business: { id: "00000000-0000-7000-9000-000000000001", slug: "demo-kor-hasharon" },
  business2: { id: "00000000-0000-7000-9000-000000000020", slug: "demo-kesher-hashmal" },
  airConditioning: "00000000-0000-7000-8000-00000000c001",
  raanana: "00000000-0000-7000-8000-00000000d001",
  kfarSaba: "00000000-0000-7000-8000-00000000d002",
};

/** Signs in through the local sign-in page the way the app does (without PKCE) and returns an access token. */
export async function tokenFor(api, subject, clientId = "local-client-web") {
  const redirectUri = "http://localhost/seed-callback";
  const choose = new URL(`${api}/local-auth/choose`);
  choose.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    state: "seed",
    user: subject,
  }).toString();
  const chosen = await fetch(choose, { redirect: "manual" });
  const location = chosen.headers.get("location");
  if (!location)
    throw new Error(`local sign-in for ${subject} answered ${chosen.status}; is PROMARKET_LOCAL_SIGN_IN on?`);
  const code = new URL(location).searchParams.get("code");
  const token = await fetch(`${api}/local-auth/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      redirect_uri: redirectUri,
    }),
  });
  if (!token.ok) throw new Error(`token for ${subject}: ${token.status}`);
  return (await token.json()).access_token;
}

async function call(api, token, method, path, body, { allow = [] } = {}) {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  const json = text ? JSON.parse(text) : null;
  if (!response.ok && !allow.includes(response.status)) {
    throw new Error(`${method} ${path}: ${response.status} ${json?.code ?? ""} ${json?.detail ?? text.slice(0, 200)}`);
  }
  return { status: response.status, json };
}

export async function seedDemoActivity(api = "http://localhost:5080", log = console.log) {
  const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : {};
  const tokens = {};
  for (const subject of [demo.customer, demo.customer2, demo.pro, demo.pro2]) {
    tokens[subject] = await tokenFor(api, subject);
    await call(api, tokens[subject], "POST", "/api/v1/session");
  }
  // The operator pool's stand-in (task OPS-1): only this client's tokens reach /api/v1/platform/*.
  tokens[demo.operator] = await tokenFor(api, demo.operator, "local-operator-web");

  const org = `/api/v1/organizations/${demo.business.id}`;
  const done = (await call(api, tokens[demo.pro], "GET", `${org}/business/reviews`)).json?.items?.length > 0;

  if (!done) {
    log("Demo activity: reviews, a reply, a report and an open review link…");
    const written = [];
    const reviewers = [
      {
        subject: demo.customer,
        phone: "050-000-0101",
        name: "דנה לוי",
        scores: [5, 4, 5, 5],
        text: "הגיעו באותו יום, ניקו את המזגן ביסודיות והסבירו מה עשו. מחיר הוגן.",
      },
      {
        subject: demo.customer2,
        phone: "050-000-0102",
        name: "יוסי מזרחי",
        scores: [4, 3, 4, 4],
        text: "עבודה טובה. קצת יקר ממה שציפיתי, אבל המזגן עובד מצוין.",
      },
    ];
    for (const reviewer of reviewers) {
      const request = await call(api, tokens[demo.pro], "POST", `${org}/business/review-requests`, {
        phone: reviewer.phone,
        customerName: reviewer.name,
      });
      const token = request.json.link.split("#").at(-1);
      const [scoreQuality, scorePrice, scoreTime, scoreAttitude] = reviewer.scores;
      const review = await call(api, tokens[reviewer.subject], "POST", "/api/v1/reviews", {
        token,
        phone: reviewer.phone,
        scoreQuality,
        scorePrice,
        scoreTime,
        scoreAttitude,
        text: reviewer.text,
      });
      written.push(review.json.reviewId);
    }
    await call(api, tokens[demo.pro], "POST", `${org}/business/reviews/${written[0]}/reply`, {
      text: "תודה דנה, שמחנו לעזור. נתראה בניקוי הבא.",
    });
    await call(api, tokens[demo.pro], "POST", `${org}/business/reviews/${written[1]}/reports`, {
      reason: "other",
      note: "דוגמה לדיווח בתור של המפעיל",
    });

    const open = await call(api, tokens[demo.pro], "POST", `${org}/business/review-requests`, {
      phone: "050-000-0103",
      customerName: "לקוח לדוגמה",
    });
    state.reviewLink = open.json.link;
  }

  const verification = await call(
    api,
    tokens[demo.pro2],
    "GET",
    `/api/v1/organizations/${demo.business2.id}/business/verification`,
  );
  if (verification.json?.status === "pending" && !verification.json?.submittedAt) {
    log("Demo activity: a verification request for the operator's queue…");
    await call(api, tokens[demo.pro2], "POST", `/api/v1/organizations/${demo.business2.id}/business/verification`, {
      registrationNumber: "514000123",
      licenceNumber: "123456",
    });
  }

  if (!state.inquiries) {
    const first = await call(
      api,
      tokens[demo.customer],
      "POST",
      "/api/v1/me/inquiries",
      {
        businessSlug: demo.business.slug,
        tradeId: demo.airConditioning,
        cityId: demo.raanana,
        description: "המזגן בסלון מטפטף מים ולא מקרר. מזגן עילי בן שש שנים.",
        urgency: "this_week",
        preferredTime: "אחר הצהריים",
        neighbourhood: "מרכז העיר",
      },
      { allow: [404, 405] },
    );
    if (first.status === 404 || first.status === 405) {
      log("Demo activity: inquiries are not in this API yet (M-5); skipped.");
    } else {
      log("Demo activity: inquiries with a short chat…");
      const id = first.json.id ?? first.json.inquiryId ?? first.json.inquiry?.id;
      await call(
        api,
        tokens[demo.pro],
        "POST",
        `${org}/inquiries/${id}/messages`,
        { body: "שלום דנה, אפשר להגיע ביום רביעי בין 15:00 ל־17:00. מתאים?" },
        { allow: [400, 404, 409] },
      );
      await call(
        api,
        tokens[demo.customer],
        "POST",
        `/api/v1/me/inquiries/${id}/messages`,
        { body: "מעולה, רביעי מתאים. תודה." },
        { allow: [400, 404, 409] },
      );
      await call(
        api,
        tokens[demo.customer2],
        "POST",
        "/api/v1/me/inquiries",
        {
          businessSlug: demo.business.slug,
          tradeId: demo.airConditioning,
          cityId: demo.kfarSaba,
          description: "דרושה התקנה של מזגן עילי חדש בחדר השינה, כולל נקודת חשמל אם אפשר.",
          urgency: "flexible",
        },
        { allow: [400, 404, 409, 429] },
      );
      state.inquiries = true;
    }
  }

  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(statePath, JSON.stringify(state, null, 2));
  return state;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const state = await seedDemoActivity(process.argv[2] ?? "http://localhost:5080");
  console.log(`Review link (open, for /r): ${state.reviewLink ?? "(none)"}`);
}
