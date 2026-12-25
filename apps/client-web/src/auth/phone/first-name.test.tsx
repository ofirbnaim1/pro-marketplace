import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, sampleMe, signedInRoutes } from "../../test/api";
import { signedOutAuth } from "../../test/auth";

const nameless = { ...sampleMe, displayName: null, email: null, phone: "+972501234567", memberships: [] };

async function signInByPhone(api: Record<string, unknown>) {
  const auth = signedOutAuth();
  const stub = apiStub({ ...signedInRoutes, ...api });
  const router = createMemoryRouter(routes, { initialEntries: ["/login?returnTo=%2Fme%2Finquiries"] });
  render(<App router={router} auth={auth} apiUrl="https://api.test" fetch={stub.fetch} />);
  // The sign-in page is on screen (it loads lazily) before the code is accepted.
  await screen.findByRole("heading", { level: 1 });
  act(() => auth.adoptPhone({ accessToken: "access-1", refreshToken: "refresh-1", expiresIn: 3600 }));
  return { stub, router };
}

describe("the first name after a phone sign-up (M-6)", () => {
  it("asks a new account for its first name and saves it", async () => {
    const { stub, router } = await signInByPhone({
      "POST /api/v1/session": nameless,
      "PATCH /api/v1/me": { ...nameless, displayName: "יעל" },
      "GET /api/v1/me/inquiries": { items: [], unreadConversations: 0, newCount: 0 },
    });
    expect(await screen.findByRole("heading", { level: 1, name: "איך קוראים לך?" })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("שם פרטי"), "יעל");
    await userEvent.click(screen.getByRole("button", { name: "המשך" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/me/inquiries"));
    expect(stub.bodies).toContainEqual({ displayName: "יעל" });
  });

  it("can be skipped", async () => {
    const { stub, router } = await signInByPhone({
      "POST /api/v1/session": nameless,
      "GET /api/v1/me/inquiries": { items: [], unreadConversations: 0, newCount: 0 },
    });
    await userEvent.click(await screen.findByRole("button", { name: "דילוג" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/me/inquiries"));
    expect(stub.requests.some((request) => request.method === "PATCH")).toBe(false);
  });

  it("goes straight on for an account that has a name", async () => {
    const { router } = await signInByPhone({
      "POST /api/v1/session": { ...nameless, displayName: "יעל כהן" },
      "GET /api/v1/me/inquiries": { items: [], unreadConversations: 0, newCount: 0 },
    });
    await waitFor(() => expect(router.state.location.pathname).toBe("/me/inquiries"));
    expect(screen.queryByRole("heading", { name: "איך קוראים לך?" })).not.toBeInTheDocument();
  });
});
