import type { AuthClient } from "@promarket/api-client/auth";
import { render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { apiStub, signedInRoutes } from "../test/api";
import { signedInAuth, signedOutAuth } from "../test/auth";
import { App } from "./App";
import { lazyScreen } from "./lazyScreen";
import { routes } from "./routes";

// Built at runtime so the secret scan never sees a token-shaped literal (.gitleaksignore).
const token = "tok_" + "a".repeat(40);
const code = "join_" + "b".repeat(20);

function renderAt(url: string, auth: AuthClient = signedInAuth()) {
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(<App router={router} auth={auth} apiUrl="https://api.test" fetch={apiStub(signedInRoutes).fetch} />);
  return router;
}

describe("client-web routes", () => {
  it("renders the member home at /", async () => {
    renderAt("/");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(
      /(לילה טוב|בוקר טוב|צהריים טובים|ערב טוב), נגה/,
    );
  });

  it.each([
    ["/profile", "/me", ""],
    ["/profile/notifications?from=mail", "/me/notifications", "?from=mail"],
  ])("moves Tempo's %s to docs/51's path (C-4)", async (from, to, search) => {
    const router = renderAt(from);
    await waitFor(() => expect(router.state.location.pathname).toBe(to));
    expect(router.state.location.search).toBe(search);
  });

  it("asks a signed-out visitor to sign in for an invitation, then drops the fragment", async () => {
    const router = renderAt(`/invite#${token}`, signedOutAuth());
    expect(await screen.findByRole("heading", { name: "הוזמנתם לעסק" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/invite");
    expect(router.state.location.hash).toBe("");
  });

  it("asks a signed-out visitor to sign in to join, then drops the fragment", async () => {
    const router = renderAt(`/join#${code}`, signedOutAuth());
    expect(await screen.findByRole("heading", { name: "הצטרפות לעסק" })).toBeInTheDocument();
    expect(router.state.location.hash).toBe("");
  });

  it.each(["/invite", "/join", "/invite#", "/invite#tok_123", "/join#short"])(
    "shows an invalid-link message at %s",
    (url) => {
      renderAt(url);
      expect(screen.getByRole("alert")).toHaveTextContent("הקישור לא תקין");
    },
  );

  it("does not take the token from a path segment, nor send it to the directory", async () => {
    const stub = apiStub(signedInRoutes);
    const router = createMemoryRouter(routes, { initialEntries: [`/invite/${token}`] });
    render(<App router={router} auth={signedInAuth()} apiUrl="https://api.test" fetch={stub.fetch} />);
    expect(await screen.findByRole("heading", { name: "הדף לא נמצא" })).toBeInTheDocument();
    expect(stub.requests.some((request) => request.url.includes(token))).toBe(false);
  });

  it("shows the screen skeleton while a page outside the member layout loads its chunk (board #523, O2)", () => {
    const never = () => new Promise<Record<"Page", () => null>>(() => undefined);
    const router = createMemoryRouter([{ path: "/prices", ...lazyScreen(never, "Page") }], {
      initialEntries: ["/prices"],
    });
    render(<App router={router} auth={signedOutAuth()} apiUrl="https://api.test" fetch={apiStub({}).fetch} />);
    expect(screen.getByText("טוענים…").closest("main")).toHaveAttribute("aria-busy", "true");
  });
});
