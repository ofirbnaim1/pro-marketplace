import { render, screen, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, membershipAs, sampleMe } from "../../test/api";
import { signedInAuth } from "../../test/auth";
import { RULES } from "./rules";

// LEGAL-1: "הכללים שלכם", the owner's summary of the rules, and the notices that point to it.
afterEach(() => vi.unstubAllEnvs());

const studio = sampleMe.memberships[0]!;

function renderAt(url: string, routesForApi: Record<string, unknown> = {}, membership = membershipAs("owner")) {
  const api = apiStub({
    "POST /api/v1/session": { ...sampleMe, memberships: [membership] },
    [`GET /api/v1/organizations/${studio.organization.id}/members`]: { items: [], nextBefore: null },
    ...routesForApi,
  });
  render(
    <App
      router={createMemoryRouter(routes, { initialEntries: [url] })}
      auth={signedInAuth()}
      apiUrl="https://api.test"
      fetch={api.fetch}
    />,
  );
  return api;
}

describe("הכללים שלכם", () => {
  it("lists each rule with where to act and the clause of the terms", async () => {
    renderAt("/o/neshima/rules");
    expect(await screen.findByRole("heading", { level: 1, name: "הכללים שלכם" })).toBeInTheDocument();
    for (const rule of RULES) {
      const card = screen.getByRole("region", { name: rule.title });
      for (const link of rule.links) {
        expect(within(card).getByRole("link", { name: link.label })).toHaveAttribute("href", `/o/neshima/${link.to}`);
      }
      expect(within(card).getByRole("link", { name: rule.terms.label })).toHaveAttribute(
        "href",
        `/terms#${rule.terms.anchor}`,
      );
    }
  });

  it("states the rules the code enforces", async () => {
    renderAt("/o/neshima/rules");
    await screen.findByRole("heading", { level: 1, name: "הכללים שלכם" });
    expect(screen.getByText(/עונים לכל פנייה בתוך 24 שעות/)).toBeInTheDocument();
    expect(screen.getByText(/שלוש פניות ברצף שלא נענו בזמן משהות/)).toBeInTheDocument();
    expect(screen.getByText(/אי אפשר לערוך או למחוק ביקורת/)).toBeInTheDocument();
    expect(screen.getByText(/30 הימים הראשונים בחינם/)).toBeInTheDocument();
    expect(screen.getByText(/49\s₪ לחודש במחיר מייסדים/)).toBeInTheDocument();
    expect(screen.getByText(/עוד 7 ימים/)).toBeInTheDocument();
    expect(screen.getByText(/חודש מנוי נוסף/)).toBeInTheDocument();
  });

  it("leaves the links to the terms out where the build hides them", async () => {
    vi.stubEnv("VITE_LEGAL_PUBLISHED", "false");
    renderAt("/o/neshima/rules");
    await screen.findByRole("heading", { level: 1, name: "הכללים שלכם" });
    expect(screen.queryByRole("link", { name: /תקנון/ })).toBeNull();
  });

  it("is in the menu beside help, and the failed-renewal notice points to its billing rule", async () => {
    renderAt("/o/neshima", {}, membershipAs("owner", { subscriptionState: "past_due" }));
    const menu = await screen.findByRole("navigation", { name: "ניהול העסק" });
    expect(menu).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "הכללים שלכם" })).toHaveAttribute("href", "/o/neshima/rules");
    expect(await screen.findByRole("link", { name: "מה הכלל" })).toHaveAttribute("href", "/o/neshima/rules#billing");
  });
});
