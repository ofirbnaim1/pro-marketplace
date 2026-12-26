import { legalDocuments, legalVersion } from "@promarket/legal";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, problem } from "../../test/api";
import { signedInAuth, signedOutAuth } from "../../test/auth";
import { createStudio, testNow } from "../../test/studio";

// LEGAL-1: the terms and privacy pages in this app, the footer links, and the acceptance screen with its record.
afterEach(() => vi.unstubAllEnvs());

const status = (over: Record<string, unknown> = {}) => ({
  version: legalVersion.version,
  effectiveDate: legalVersion.effectiveDate,
  contentHash: legalVersion.contentHash,
  accepted: false,
  acceptedVersion: null,
  acceptedAt: null,
  ...over,
});

function renderAt(url: string, routesOverride: Record<string, unknown> = {}, signedIn = true) {
  const studio = createStudio();
  const api = apiStub({ ...studio.routes, ...routesOverride });
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(
    <div dir="rtl">
      <App
        router={router}
        auth={signedIn ? signedInAuth() : signedOutAuth()}
        apiUrl="https://api.test"
        fetch={api.fetch}
        now={testNow}
      />
    </div>,
  );
  return { api, router };
}

const termsRequests = (api: ReturnType<typeof apiStub>) => api.requests.filter((r) => r.url.includes("/me/terms"));

describe("the terms and privacy pages", () => {
  it("shows the terms as a draft, with the banner, the version and the contents, under a local development server", async () => {
    renderAt("/terms", {}, false);
    expect(await screen.findByRole("heading", { level: 1, name: "תקנון שימוש" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("טיוטה, בבדיקה משפטית");
    expect(screen.getByText(legalVersion.version)).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "תוכן העניינים" })).toBeInTheDocument();
    expect(document.head.querySelector('meta[name="robots"][content="noindex"]')).not.toBeNull();
    const first = legalDocuments.terms.blocks.find((block) => block.type === "h2");
    expect(first && "text" in first && screen.getAllByText(first.text).length).toBeGreaterThan(0);
  });

  it("shows the privacy policy with its table", async () => {
    renderAt("/privacy", {}, false);
    expect(await screen.findByRole("heading", { level: 1, name: "מדיניות פרטיות" })).toBeInTheDocument();
    expect(screen.getAllByRole("table").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "תקנון שימוש" })).toHaveAttribute("href", "/terms");
  });

  it("drops the draft banner and the noindex once the build publishes the texts", async () => {
    vi.stubEnv("VITE_LEGAL_PUBLISHED", "true");
    renderAt("/terms", {}, false);
    await screen.findByRole("heading", { level: 1, name: "תקנון שימוש" });
    expect(screen.queryByText(/טיוטה, בבדיקה משפטית/)).toBeNull();
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
  });

  it("is not found where the build does not publish the texts", async () => {
    vi.stubEnv("VITE_LEGAL_PUBLISHED", "false");
    renderAt("/terms", {}, false);
    expect(await screen.findByRole("heading", { level: 1, name: "הדף לא נמצא" })).toBeInTheDocument();
    renderAt("/privacy", {}, false);
    expect(await screen.findAllByRole("heading", { level: 1, name: "הדף לא נמצא" })).not.toHaveLength(0);
  });

  it("links both texts from the footer next to the accessibility statement, and hides the links when off", async () => {
    renderAt("/accessibility", {}, false);
    await screen.findByRole("heading", { level: 1, name: "הצהרת נגישות" });
    const footer = screen.getByRole("contentinfo");
    expect(within(footer).getByRole("link", { name: "תקנון" })).toHaveAttribute("href", "/terms");
    expect(within(footer).getByRole("link", { name: "מדיניות פרטיות" })).toHaveAttribute("href", "/privacy");
    expect(within(footer).getByRole("link", { name: "הצהרת נגישות" })).toBeInTheDocument();
  });

  it("does not link the texts from the footer when the build hides them", async () => {
    vi.stubEnv("VITE_LEGAL_PUBLISHED", "false");
    renderAt("/accessibility", {}, false);
    await screen.findByRole("heading", { level: 1, name: "הצהרת נגישות" });
    const footer = screen.getByRole("contentinfo");
    expect(within(footer).queryByRole("link", { name: "תקנון" })).toBeNull();
    expect(within(footer).queryByRole("link", { name: "מדיניות פרטיות" })).toBeNull();
  });
});

describe("accepting the terms", () => {
  it("holds a new account on an unticked box, then records the version and app and opens the app", async () => {
    const accepted = status({
      accepted: true,
      acceptedVersion: legalVersion.version,
      acceptedAt: "2026-12-25T10:00:00Z",
    });
    const { api } = renderAt("/me", {
      "GET /api/v1/me/terms": status(),
      "POST /api/v1/me/terms/accept": accepted,
    });

    expect(await screen.findByRole("heading", { level: 1, name: "לפני שממשיכים" })).toBeInTheDocument();
    const box = screen.getByRole("checkbox", { name: "קראתי את התקנון ואת מדיניות הפרטיות, והם מקובלים עליי" });
    expect(box).not.toBeChecked();
    const form = within(screen.getByRole("main"));
    expect(form.getByRole("link", { name: "התקנון" })).toHaveAttribute("href", "/terms");
    expect(form.getByRole("link", { name: "מדיניות הפרטיות" })).toHaveAttribute("href", "/privacy");

    // Without the tick nothing is sent.
    await userEvent.click(screen.getByRole("button", { name: "המשך" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("סמנו שקראתם ואתם מסכימים");
    expect(api.requests.some((r) => r.method === "POST" && r.url.endsWith("/me/terms/accept"))).toBe(false);

    await userEvent.click(box);
    await userEvent.click(screen.getByRole("button", { name: "המשך" }));
    expect(await screen.findByRole("heading", { level: 1, name: "נגה רוזן" })).toBeInTheDocument();
    const post = api.requests.findIndex((r) => r.method === "POST" && r.url.endsWith("/me/terms/accept"));
    expect(api.bodies[post]).toEqual({ version: legalVersion.version, app: "client_web" });
  });

  it("asks again, and says the text changed, when an older version was accepted", async () => {
    renderAt("/me", {
      "GET /api/v1/me/terms": status({ acceptedVersion: "2020-01-01-old", acceptedAt: "2020-01-01T10:00:00Z" }),
    });
    expect(await screen.findByRole("heading", { level: 1, name: "התקנון עודכן" })).toBeInTheDocument();
    expect(screen.getByText(/כדי להמשיך להשתמש ב־ProMarket צריך לאשר את הנוסח החדש/)).toBeInTheDocument();
  });

  it("says so in Hebrew when the page shown was out of date", async () => {
    renderAt("/me", {
      "GET /api/v1/me/terms": status(),
      "POST /api/v1/me/terms/accept": problem(409, "terms.version_outdated"),
    });
    await userEvent.click(await screen.findByRole("checkbox"));
    await userEvent.click(screen.getByRole("button", { name: "המשך" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("התקנון עודכן");
  });

  it("opens the app for an account that already accepted, and when the status cannot be read", async () => {
    renderAt("/me", { "GET /api/v1/me/terms": status({ accepted: true, acceptedVersion: legalVersion.version }) });
    expect(await screen.findByRole("heading", { level: 1, name: "נגה רוזן" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /קראתי/ })).toBeNull();

    renderAt("/me", { "GET /api/v1/me/terms": json({}, 500) });
    expect((await screen.findAllByRole("heading", { level: 1, name: "נגה רוזן" })).length).toBeGreaterThan(0);
  });

  it("asks nothing, and sends no request, while the build hides the legal texts", async () => {
    vi.stubEnv("VITE_LEGAL_PUBLISHED", "false");
    const { api } = renderAt("/me", { "GET /api/v1/me/terms": status() });
    expect(await screen.findByRole("heading", { level: 1, name: "נגה רוזן" })).toBeInTheDocument();
    expect(termsRequests(api)).toHaveLength(0);
  });
});
