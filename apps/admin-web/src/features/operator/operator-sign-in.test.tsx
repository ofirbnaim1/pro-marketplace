import type { AuthClient } from "@promarket/api-client/auth";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { useApi } from "../../api/ApiProvider";
import { ApiProvider } from "../../api/ApiProvider";
import { safeOperatorReturnTo } from "../../auth/operator/OperatorSignIn";
import { apiStub, problem, sampleMe } from "../../test/api";
import {
  memoryStorage,
  signedInAuth,
  signedInOperatorAuth,
  signedOutAuth,
  signedOutOperatorAuth,
  testOperatorAuthConfig,
} from "../../test/auth";
import { screenWidth } from "../../test/screens";

// Task OPS-1: the ProMarket team signs in to /operator/* with the operator pool, in a session of its own.

const empty = { "GET /api/v1/platform/marketplace/review-reports": { items: [] } };

function renderAt(
  url: string,
  { auth = signedInAuth(), operatorAuth = signedInOperatorAuth() as AuthClient | null, api = apiStub(empty) } = {},
) {
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(<App router={router} auth={auth} operatorAuth={operatorAuth} apiUrl="https://api.test" fetch={api.fetch} />);
  return { router, api };
}

describe("operator sign-in (OPS-1)", () => {
  it.each([360, 1280])(
    "sends a signed-out operator to /operator/login, then to the operator pool, at %i px",
    async (width) => {
      const restore = screenWidth(width);
      try {
        const redirect = vi.fn();
        const { router, api } = renderAt("/operator/reviews", {
          operatorAuth: signedOutOperatorAuth({ redirect }),
        });
        expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("התחברות צוות ProMarket");
        expect(router.state.location.pathname).toBe("/operator/login");
        expect(router.state.location.search).toBe("?returnTo=%2Foperator%2Freviews");
        expect(api.requests).toHaveLength(0);

        await userEvent.click(screen.getByRole("button", { name: "התחברות לצוות" }));
        await waitFor(() => expect(redirect).toHaveBeenCalled());
        const url = new URL(redirect.mock.calls[0]![0] as string);
        expect(url.origin).toBe(testOperatorAuthConfig.cognitoDomain);
        expect(url.pathname).toBe("/oauth2/authorize");
        expect(url.searchParams.get("client_id")).toBe(testOperatorAuthConfig.clientId);
        expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:5173/operator/auth/callback");
      } finally {
        restore();
      }
    },
    20_000,
  );

  it("does not let the console's sign-in open the operator's screens", async () => {
    const { router, api } = renderAt("/operator/verifications", { operatorAuth: signedOutOperatorAuth() });
    expect(await screen.findByRole("button", { name: "התחברות לצוות" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/operator/login");
    expect(api.requests).toHaveLength(0);
  }, 20_000);

  it("sends the operator's token, never the console's, and only to the platform routes", async () => {
    const { api } = renderAt("/operator/reviews");
    expect(await screen.findByRole("heading", { level: 1, name: "דיווחים על ביקורות" })).toBeInTheDocument();
    await waitFor(() => expect(api.requests.length).toBeGreaterThan(0));
    for (const request of api.requests) {
      expect(new URL(request.url).pathname).toMatch(/^\/api\/v1\/platform\//);
      expect(request.headers.get("Authorization")).toBe("Bearer operator-access-1");
    }
    // An operator has no customer account: no POST /session.
    expect(api.requests.some((r) => r.url.endsWith("/api/v1/session"))).toBe(false);
  }, 20_000);

  it("goes back to the operator sign-in, saying the session ended, when the API refuses the token", async () => {
    const operatorAuth = signedInOperatorAuth();
    const { router } = renderAt("/operator/reviews", {
      operatorAuth,
      api: apiStub({ "GET /api/v1/platform/marketplace/review-reports": problem(401, "auth.unauthorized") }),
    });
    expect(await screen.findByText("ההתחברות הסתיימה. התחברו שוב כדי להמשיך.")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/operator/login");
    expect(new URLSearchParams(router.state.location.search).get("returnTo")).toBe("/operator/reviews");
    expect(operatorAuth.isSignedIn).toBe(false);
  }, 20_000);

  it("ends the session when the operator pool refuses to refresh it (the 12-hour session is over)", async () => {
    const storage = memoryStorage({
      "promarket.admin-web-operator.session": JSON.stringify({
        accessToken: "old",
        refreshToken: "operator-refresh-1",
        expiresAt: Date.now() - 1,
      }),
    });
    const cognito = vi.fn(() => Promise.resolve(new Response('{"error":"invalid_grant"}', { status: 400 })));
    const operatorAuth = signedInOperatorAuth({ storage, fetch: cognito });
    const { router, api } = renderAt("/operator/reviews", { operatorAuth });
    expect(await screen.findByText("ההתחברות הסתיימה. התחברו שוב כדי להמשיך.")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/operator/login");
    expect(cognito).toHaveBeenCalled();
    for (const request of api.requests) expect(request.headers.get("Authorization")).toBeNull();
  }, 20_000);

  it("signs the operator out of the operator pool, back to /operator/login", async () => {
    const redirect = vi.fn();
    const operatorAuth = signedInOperatorAuth({ redirect, fetch: vi.fn(() => Promise.resolve(new Response())) });
    const console = signedInAuth();
    renderAt("/operator/reviews", { operatorAuth, auth: console });
    await userEvent.click(await screen.findByRole("button", { name: "התנתקות" }));
    const url = new URL(redirect.mock.calls[0]![0] as string);
    expect(url.origin).toBe(testOperatorAuthConfig.cognitoDomain);
    expect(url.pathname).toBe("/logout");
    expect(url.searchParams.get("logout_uri")).toBe("http://localhost:5173/operator/login");
    expect(operatorAuth.isSignedIn).toBe(false);
    // The console's own session is a different one and stays.
    expect(console.isSignedIn).toBe(true);
  }, 20_000);

  it("finishes the operator pool's sign-in at /operator/auth/callback", async () => {
    const flowStorage = memoryStorage({
      "promarket.admin-web-operator.signin": JSON.stringify({
        state: "s1",
        verifier: "v1",
        returnTo: "/operator/subscriptions",
      }),
    });
    const cognito = vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ access_token: "a", refresh_token: "r", expires_in: 900 }), { status: 200 }),
      ),
    );
    const operatorAuth = signedOutOperatorAuth({ flowStorage, fetch: cognito });
    const { router } = renderAt("/operator/auth/callback?code=c1&state=s1", {
      operatorAuth,
      api: apiStub({ "GET /api/v1/platform/subscriptions": { items: [], nextAfter: null } }),
    });
    await waitFor(() => expect(router.state.location.pathname).toBe("/operator/subscriptions"));
    expect(operatorAuth.isSignedIn).toBe(true);
    const [url, init] = cognito.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${testOperatorAuthConfig.cognitoDomain}/oauth2/token`);
    expect(String(init.body)).toContain("client_id=test-operator-client");
  }, 20_000);

  it("says so when the environment has no operator sign-in", async () => {
    renderAt("/operator/reviews", { operatorAuth: null, auth: signedOutAuth() });
    expect(await screen.findByText("התחברות הצוות לא הוגדרה בסביבה הזו.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "התחברות לצוות" })).not.toBeInTheDocument();
  }, 20_000);
});

describe("the API client's scope (OPS-1)", () => {
  function Probe({ path, onDone }: { path: string; onDone: (status: number) => void }) {
    const api = useApi();
    void (api.GET as (p: string) => Promise<{ response: Response }>)(path).then(({ response }) =>
      onDone(response.status),
    );
    return null;
  }

  it("never sends the console's token to the platform routes", async () => {
    const api = apiStub(empty);
    const done = vi.fn();
    render(
      <ApiProvider baseUrl="https://api.test" auth={signedInAuth()} fetch={api.fetch} scope="console">
        <Probe path="/api/v1/platform/marketplace/review-reports" onDone={done} />
      </ApiProvider>,
    );
    await waitFor(() => expect(done).toHaveBeenCalledWith(401));
    expect(api.requests).toHaveLength(0);
  });

  it("never sends the operator's token outside the platform routes", async () => {
    const api = apiStub({ "POST /api/v1/session": sampleMe });
    const done = vi.fn();
    const operatorAuth = signedInOperatorAuth();
    render(
      <ApiProvider baseUrl="https://api.test" auth={operatorAuth} fetch={api.fetch} scope="operator">
        <Probe path="/api/v1/me/profile" onDone={done} />
      </ApiProvider>,
    );
    await waitFor(() => expect(done).toHaveBeenCalledWith(401));
    expect(api.requests).toHaveLength(0);
    // A refusal made in the browser is not the API refusing the token: the session stays.
    expect(operatorAuth.isSignedIn).toBe(true);
  });
});

describe("safeOperatorReturnTo", () => {
  it.each([
    ["/operator/reviews", "/operator/reviews"],
    ["/operator/subscriptions?status=past_due", "/operator/subscriptions?status=past_due"],
    [null, "/operator"],
    ["/o/neshima/today", "/operator"],
    ["//evil.example/operator/", "/operator"],
    ["/operator/auth/callback?code=x", "/operator"],
    ["/operator/login", "/operator"],
    ["/operator/\\evil", "/operator"],
    ["https://evil.example/operator/reviews", "/operator"],
  ])("%s goes to %s", (path, expected) => {
    expect(safeOperatorReturnTo(path)).toBe(expected);
  });
});
