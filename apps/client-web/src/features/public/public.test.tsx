import type { AuthClient } from "@promarket/api-client/auth";
import type { Schemas } from "@promarket/api-client";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../../account/account";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, problem, sampleMe } from "../../test/api";
import { memoryStorage, signedInAuth, signedOutAuth } from "../../test/auth";
import { createStudio, organizationId, testNow } from "../../test/studio";
import { captureSource, currentSource, SOURCE_KEY } from "./source";

const api = "/api/v1/public/studios/neshima";

const publicStudio: Schemas["PublicStudio"] = {
  slug: "neshima",
  name: "נשימה מיזוג אוויר",
  appName: "נשימה",
  accentId: "ocean",
  logoUrl: null,
  coverUrl: null,
  timeZone: "Asia/Jerusalem",
  introOffer: null,
  openJoin: true,
};

const notMember: Me = { ...sampleMe, memberships: [] };

const joinAnswer = () =>
  json({ organizationId, membershipId: sampleMe.memberships[0]!.membershipId, created: true, introPass: null });

function renderStudioApp(
  url: string,
  { auth, routes: extra = {} }: { auth?: AuthClient; routes?: Record<string, unknown> } = {},
) {
  const basename = "/s/neshima";
  const router = createMemoryRouter(routes, { initialEntries: [basename + url], basename });
  const stub = apiStub({ ...createStudio().routes, [`GET ${api}`]: publicStudio, ...extra });
  render(
    <div dir="rtl">
      <App
        router={router}
        auth={auth ?? signedOutAuth({ basePath: basename })}
        apiUrl="https://api.test"
        fetch={stub.fetch}
        now={testNow}
        studioSlug="neshima"
      />
    </div>,
  );
  return { router, stub };
}

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  document.documentElement.removeAttribute("data-accent");
});

describe("the source of a shared link (docs/37 section 6)", () => {
  const day = 24 * 60 * 60_000;

  it("keeps a valid code for 30 days, and the latest one wins", () => {
    captureSource("?src=story7k2", 1_000);
    expect(currentSource(1_000 + 29 * day)).toBe("story7k2");
    expect(currentSource(1_000 + 30 * day)).toBeNull();
    captureSource("?src=poster01", 2_000);
    expect(currentSource(2_000)).toBe("poster01");
  });

  it.each(["?src=AB12CD", "?src=abc", "?src=<script>", "?src=", ""])("ignores %j", (search) => {
    captureSource("?src=keepme1", 0);
    captureSource(search, 1);
    expect(currentSource(1)).toBe("keepme1");
  });

  it("reads nothing from a broken entry", () => {
    window.localStorage.setItem(SOURCE_KEY, "{not json");
    expect(currentSource()).toBeNull();
  });
});

describe("a business's public page (/s/<slug>/)", () => {
  it("shows a visitor the business and the join button, without the studio's timetable", async () => {
    const { stub } = renderStudioApp("/");
    expect(await screen.findByRole("heading", { level: 1, name: "נשימה מיזוג אוויר" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "הצטרפות" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "השבוע הבא" })).toBeNull();
    expect(stub.requests.some((request) => request.url.includes("/sessions"))).toBe(false);
  });

  it("says so for a business without a public page", async () => {
    renderStudioApp("/", { routes: { [`GET ${api}`]: problem(404, "studio.not_found") } });
    expect(await screen.findByRole("heading", { name: "העסק לא נמצא" })).toBeInTheDocument();
  });

  it("asks a visitor who taps join to sign in, and comes back with the sheet open", async () => {
    const redirect = vi.fn();
    const flowStorage = memoryStorage();
    renderStudioApp("/", { auth: signedOutAuth({ redirect, flowStorage, basePath: "/s/neshima" }) });
    await userEvent.click(await screen.findByRole("button", { name: "הצטרפות" }));
    const sheet = screen.getByRole("dialog", { name: "הצטרפות לנשימה מיזוג אוויר" });
    await userEvent.click(within(sheet).getByRole("button", { name: "התחברות" }));
    await waitFor(() => expect(redirect).toHaveBeenCalledOnce());
    expect(JSON.parse(flowStorage.getItem("promarket.client-web.signin")!)).toMatchObject({
      returnTo: "/s/neshima/?reserve=1",
    });
  });

  it("shows a signed-in visitor who has not joined the public page, not an empty home", async () => {
    renderStudioApp("/", {
      auth: signedInAuth({ basePath: "/s/neshima" }),
      routes: { "POST /api/v1/session": notMember },
    });
    expect(await screen.findByRole("heading", { level: 1, name: "נשימה מיזוג אוויר" })).toBeInTheDocument();
    expect(screen.queryByText("עוד לא הצטרפתם לעסק")).not.toBeInTheDocument();
  });

  it("joins a signed-in visitor with the link's source, then shows the member app", async () => {
    captureSource("?src=story7k2");
    let joined = false;
    const { stub } = renderStudioApp("/?reserve=1", {
      auth: signedInAuth({ basePath: "/s/neshima" }),
      routes: {
        "POST /api/v1/session": () => json(joined ? sampleMe : notMember),
        [`POST ${api}/join`]: () => {
          joined = true;
          return joinAnswer();
        },
      },
    });
    const sheet = await screen.findByRole("dialog", { name: "הצטרפות לנשימה מיזוג אוויר" });
    await userEvent.click(within(sheet).getByRole("button", { name: "הצטרפות והמשך" }));

    expect(await screen.findByRole("search", { name: "חיפוש בעל מקצוע" })).toBeInTheDocument();
    const joinCall = stub.requests.findIndex((request) => request.url.endsWith("/join"));
    expect(stub.bodies[joinCall]).toEqual({ src: "story7k2" });
    expect(window.localStorage.getItem("promarket.client-web.studio")).toBe(organizationId);
  });

  it("explains a closed business's refusal in Hebrew", async () => {
    renderStudioApp("/?reserve=1", {
      auth: signedInAuth({ basePath: "/s/neshima" }),
      routes: { "POST /api/v1/session": notMember, [`POST ${api}/join`]: problem(403, "join.closed") },
    });
    const sheet = await screen.findByRole("dialog", { name: "הצטרפות לנשימה מיזוג אוויר" });
    await userEvent.click(within(sheet).getByRole("button", { name: "הצטרפות והמשך" }));
    expect(await within(sheet).findByText(/בהזמנה בלבד/)).toBeInTheDocument();
  });

  it("sends the studio's old class, week, offer and price links to not-found", async () => {
    for (const path of ["/c/0199e5a1-0000-7000-8000-000000000304", "/week/2026-10-18", "/prices"]) {
      renderStudioApp(path);
      expect(await screen.findByRole("heading", { name: "הדף לא נמצא" })).toBeInTheDocument();
      cleanup();
    }
  });
});

describe("signing up inside the sheet (board ב, branded_login)", () => {
  const password = "Correct-Horse-9";

  /** Cognito's JSON API by `X-Amz-Target`; `SignUp` can answer that the email is taken. */
  function cognitoStub({ taken = false } = {}) {
    const calls: { target: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        const target = String(new Headers(init?.headers).get("X-Amz-Target")).split(".").pop()!;
        calls.push({ target, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
        const headers = { "Content-Type": "application/x-amz-json-1.1" };
        if (target === "SignUp" && taken)
          return new Response(JSON.stringify({ __type: "UsernameExistsException" }), { status: 400, headers });
        const body =
          target === "SignUp" || target === "ConfirmSignUp"
            ? { Session: `${target}-session` }
            : { AuthenticationResult: { AccessToken: "access", RefreshToken: "refresh", ExpiresIn: 3600 } };
        return new Response(JSON.stringify(body), { headers });
      }),
    );
    return calls;
  }

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("signs a newcomer up with the code, saves the name and joins, all on the public page", async () => {
    vi.stubEnv("VITE_BRANDED_LOGIN", "true");
    const cognito = cognitoStub();
    let joined = false;
    const { stub } = renderStudioApp("/", {
      routes: {
        "POST /api/v1/session": () => json(joined ? sampleMe : notMember),
        "PATCH /api/v1/me": () => json(notMember),
        [`POST ${api}/join`]: () => {
          joined = true;
          return joinAnswer();
        },
      },
    });

    await userEvent.click(await screen.findByRole("button", { name: "הצטרפות" }));
    const sheet = screen.getByRole("dialog", { name: "הצטרפות לנשימה מיזוג אוויר" });
    await userEvent.type(within(sheet).getByLabelText("שם מלא"), "נגה כהן");
    await userEvent.type(within(sheet).getByLabelText("אימייל"), "noga@example.com");
    await userEvent.type(within(sheet).getByLabelText("סיסמה"), password);
    await userEvent.click(within(sheet).getByRole("button", { name: "שלחו קוד והצטרפו" }));

    expect(await within(sheet).findByText(/שלחנו אליו קוד בן שש ספרות/)).toBeInTheDocument();
    await userEvent.type(within(sheet).getByLabelText("קוד בן שש ספרות"), "123456");
    await userEvent.click(within(sheet).getByRole("button", { name: "אישור והצטרפות" }));

    expect(await screen.findByRole("search", { name: "חיפוש בעל מקצוע" })).toBeInTheDocument();
    expect(cognito.map((call) => call.target)).toEqual(["SignUp", "ConfirmSignUp", "InitiateAuth"]);
    expect(cognito[1]!.body).toMatchObject({ ConfirmationCode: "123456", Session: "SignUp-session" });
    const order = stub.requests.map((request) => `${request.method} ${new URL(request.url).pathname}`);
    const named = order.indexOf("PATCH /api/v1/me");
    expect(stub.bodies[named]).toEqual({ displayName: "נגה כהן" });
    expect(named).toBeLessThan(order.indexOf(`POST ${api}/join`));
  });

  it("reads a taken email like a new one, and keeps the usual sign-in one tap away", async () => {
    vi.stubEnv("VITE_BRANDED_LOGIN", "true");
    cognitoStub({ taken: true });
    const { router } = renderStudioApp("/?reserve=1");
    const sheet = await screen.findByRole("dialog", { name: "הצטרפות לנשימה מיזוג אוויר" });
    await userEvent.type(within(sheet).getByLabelText("שם מלא"), "נגה כהן");
    await userEvent.type(within(sheet).getByLabelText("אימייל"), "noga@example.com");
    await userEvent.type(within(sheet).getByLabelText("סיסמה"), password);
    await userEvent.click(within(sheet).getByRole("button", { name: "שלחו קוד והצטרפו" }));
    expect(await within(sheet).findByText(/אם האימייל פנוי, שלחנו אליו קוד/)).toBeInTheDocument();

    await userEvent.click(within(sheet).getByRole("button", { name: "שינוי הפרטים" }));
    await userEvent.click(within(sheet).getByRole("button", { name: "כבר יש לכם חשבון? כניסה" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/s/neshima/login"));
    expect(new URLSearchParams(router.state.location.search).get("returnTo")).toBe("/?reserve=1");
  });
});

describe("text a business typed is shown as text, never as markup", () => {
  it("on the public page", async () => {
    const hostile = '<script>alert(1)</script> "x" & <b>bold</b>';
    renderStudioApp("/", { routes: { [`GET ${api}`]: { ...publicStudio, name: hostile, appName: hostile } } });
    expect(await screen.findByRole("heading", { level: 1, name: hostile })).toBeInTheDocument();
    expect(document.body.textContent).toContain(hostile);
    expect(document.body.querySelector("script")).toBeNull();
    expect(document.body.querySelector("b")).toBeNull();
  });
});

describe("a member's invite (SL-8, board ה)", () => {
  const link = (inviterFirstName: string | null, reward: { productName: string } | null = null) => ({
    [`GET ${api}/links/abc123xy`]: { target: { kind: "studio", id: null }, inviterFirstName, reward },
  });
  const url = "/?src=abc123xy";

  it("names the friend who sent the link, above the business", async () => {
    renderStudioApp(url, { routes: link("נגה") });
    expect(await screen.findByText("מזמינה אותך")).toBeInTheDocument();
    expect(screen.getByText("נגה", { selector: "bdi" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "נשימה מיזוג אוויר" })).toBeInTheDocument();
  });

  it("shows nothing when her name is hidden", async () => {
    const { stub } = renderStudioApp(url, { routes: link(null) });
    expect(await screen.findByRole("heading", { level: 1, name: "נשימה מיזוג אוויר" })).toBeInTheDocument();
    await waitFor(() => expect(stub.requests.some((request) => request.url.endsWith("/links/abc123xy"))).toBe(true));
    expect(screen.queryByText("מזמינה אותך")).not.toBeInTheDocument();
  });

  it("looks nothing up without a source", async () => {
    const { stub } = renderStudioApp("/");
    expect(await screen.findByRole("heading", { level: 1, name: "נשימה מיזוג אוויר" })).toBeInTheDocument();
    expect(stub.requests.some((request) => request.url.includes("/links/"))).toBe(false);
  });

  it("renders a hostile name as text", async () => {
    const hostile = "<img src=x onerror=alert(1)>";
    renderStudioApp(url, { routes: link(hostile) });
    expect(await screen.findByText(hostile, { selector: "bdi" })).toBeInTheDocument();
    expect(document.querySelector("img[src='x']")).toBeNull();
  });
});
