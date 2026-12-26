import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, problem } from "../../test/api";
import { memoryStorage, sessionStorageWith, signedInAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";
import { createStudio, testNow } from "../../test/studio";

function renderProfile(exportMe: unknown, auth = signedInAuth()) {
  const studio = createStudio();
  const api = apiStub({ ...studio.routes, "GET /api/v1/me/export": exportMe });
  const router = createMemoryRouter(routes, { initialEntries: ["/me"] });
  render(
    <div dir="rtl">
      <App router={router} auth={auth} apiUrl="https://api.test" fetch={api.fetch} now={testNow} />
    </div>,
  );
  return { api, router };
}

let restoreWidth: (() => void) | null = null;
afterEach(() => {
  restoreWidth?.();
  restoreWidth = null;
  vi.restoreAllMocks();
});

describe("ייצוא המידע שלי (PRIV-1)", () => {
  it.each([360, 1280])("downloads everything about the account as one JSON file, at %i px", async (width) => {
    restoreWidth = screenWidth(width);
    const createObjectURL = vi.fn(() => "blob:test");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const { api } = renderProfile(() => json({ exportedAt: "2026-12-25T08:00:00Z", account: { displayName: "נוגה" } }));

    await userEvent.click(await screen.findByRole("button", { name: /ייצוא המידע שלי/ }));

    expect(await screen.findByText(/הקובץ ירד/)).toBeInTheDocument();
    expect(api.requests.some((r) => r.method === "GET" && r.url.endsWith("/api/v1/me/export"))).toBe(true);
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
  });

  it("explains a step-up in Hebrew and sends a password session through sign-in again", async () => {
    const redirect = vi.fn();
    renderProfile(problem(401, "auth.step_up_required"), signedInAuth({ redirect }));

    await userEvent.click(await screen.findByRole("button", { name: /ייצוא המידע שלי/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("אפשר לייצא אותו רק זמן קצר אחרי כניסה לחשבון");
    await userEvent.click(screen.getByRole("button", { name: "התחברות מחדש" }));
    await waitFor(() => expect(redirect).toHaveBeenCalledOnce());
    expect(String(redirect.mock.calls[0]![0])).toContain("/logout");
  });

  it("sends a phone session to the phone sign-in screen, and back to the account afterwards", async () => {
    const auth = signedInAuth({
      storage: sessionStorageWith({
        accessToken: "access-1",
        refreshToken: "refresh-1",
        expiresAt: Date.now() + 3_600_000,
        kind: "phone",
      }),
      flowStorage: memoryStorage(),
    });
    const { router } = renderProfile(problem(401, "auth.step_up_required"), auth);

    await userEvent.click(await screen.findByRole("button", { name: /ייצוא המידע שלי/ }));
    await userEvent.click(await screen.findByRole("button", { name: "התחברות מחדש" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(router.state.location.search).toBe("?returnTo=%2Fme");
    expect(auth.isSignedIn).toBe(false);
  });
});
