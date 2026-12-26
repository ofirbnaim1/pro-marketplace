import { legalVersion } from "@promarket/legal";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, membershipAs, sampleMe } from "../../test/api";
import { signedInAuth, signedOutAuth } from "../../test/auth";

// LEGAL-1: the terms and privacy pages in the console, the footer links, and the acceptance screen with its record.
afterEach(() => vi.unstubAllEnvs());

const studio = sampleMe.memberships[0]!;
const status = (over: Record<string, unknown> = {}) => ({
  version: legalVersion.version,
  effectiveDate: legalVersion.effectiveDate,
  contentHash: legalVersion.contentHash,
  accepted: false,
  acceptedVersion: null,
  acceptedAt: null,
  ...over,
});

function renderAt(url: string, routesForApi: Record<string, unknown> = {}, signedIn = true) {
  const api = apiStub({
    "POST /api/v1/session": { ...sampleMe, memberships: [membershipAs("owner")] },
    [`GET /api/v1/organizations/${studio.organization.id}/members`]: { items: [], nextBefore: null },
    ...routesForApi,
  });
  render(
    <App
      router={createMemoryRouter(routes, { initialEntries: [url] })}
      auth={signedIn ? signedInAuth() : signedOutAuth()}
      apiUrl="https://api.test"
      fetch={api.fetch}
    />,
  );
  return api;
}

describe("the terms and privacy pages in the console", () => {
  it("shows both texts as a draft under a local development server, and links them from the footer", async () => {
    renderAt("/terms", {}, false);
    expect(await screen.findByRole("heading", { level: 1, name: "תקנון שימוש" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("טיוטה, בבדיקה משפטית");
    const footer = screen.getByRole("contentinfo");
    expect(within(footer).getByRole("link", { name: "תקנון" })).toHaveAttribute("href", "/terms");
    expect(within(footer).getByRole("link", { name: "מדיניות פרטיות" })).toHaveAttribute("href", "/privacy");
    expect(within(footer).getByRole("link", { name: "הצהרת נגישות" })).toBeInTheDocument();
  });

  it("is not found, and not linked, where the build does not publish the texts", async () => {
    vi.stubEnv("VITE_LEGAL_PUBLISHED", "false");
    renderAt("/privacy", {}, false);
    expect(await screen.findByRole("heading", { level: 1, name: "הדף לא נמצא" })).toBeInTheDocument();
    expect(within(screen.getByRole("contentinfo")).queryByRole("link", { name: "תקנון" })).toBeNull();
  });
});

describe("a business accepting the terms", () => {
  it("holds a new professional on an unticked box before the console, and records the console as the app", async () => {
    const accepted = status({ accepted: true, acceptedVersion: legalVersion.version });
    const api = renderAt("/o/neshima", {
      "GET /api/v1/me/terms": status(),
      "POST /api/v1/me/terms/accept": accepted,
    });
    expect(await screen.findByRole("heading", { level: 1, name: "לפני שממשיכים" })).toBeInTheDocument();
    expect(screen.getByText(/לבעלי עסקים: התקנון כולל פרקים/)).toBeInTheDocument();
    const box = screen.getByRole("checkbox", { name: "קראתי את התקנון ואת מדיניות הפרטיות, והם מקובלים עליי" });
    expect(box).not.toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "המשך" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("סמנו שקראתם ואתם מסכימים");
    await userEvent.click(box);
    await userEvent.click(screen.getByRole("button", { name: "המשך" }));
    expect(await screen.findByRole("navigation", { name: "ניהול העסק" }, { timeout: 3000 })).toBeInTheDocument();
    const post = api.requests.findIndex((r) => r.method === "POST" && r.url.endsWith("/me/terms/accept"));
    expect(api.bodies[post]).toEqual({ version: legalVersion.version, app: "console" });
  });

  it("asks again after a newer version, and lets an account that accepted straight in", async () => {
    renderAt("/o/neshima", { "GET /api/v1/me/terms": status({ acceptedVersion: "2020-01-01-old" }) });
    expect(await screen.findByRole("heading", { level: 1, name: "התקנון עודכן" })).toBeInTheDocument();
  });

  it("opens the console for an account that already accepted the current version", async () => {
    renderAt("/o/neshima", {
      "GET /api/v1/me/terms": status({ accepted: true, acceptedVersion: legalVersion.version }),
    });
    expect(await screen.findByRole("navigation", { name: "ניהול העסק" }, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /קראתי/ })).toBeNull();
  });
});
