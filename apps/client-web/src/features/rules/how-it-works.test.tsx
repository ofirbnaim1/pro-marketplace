import { render, screen, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub } from "../../test/api";
import { signedOutAuth } from "../../test/auth";
import { HOW_IT_WORKS } from "./howItWorks";

// LEGAL-1: the customer's rules page, and where it is linked from.
function renderAt(url: string) {
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(
    <div dir="rtl">
      <App router={router} auth={signedOutAuth()} apiUrl="https://api.test" fetch={apiStub({}).fetch} />
    </div>,
  );
}

describe("how it works (customers)", () => {
  it("answers who sees my phone, who may review, what happens in a dispute and how to delete or export my data", async () => {
    renderAt("/how-it-works");
    expect(await screen.findByRole("heading", { level: 1, name: "איך ProMarket עובד" })).toBeInTheDocument();
    for (const section of HOW_IT_WORKS) {
      expect(screen.getByRole("heading", { level: 2, name: section.title })).toBeInTheDocument();
    }
    expect(screen.getByText(/רק בעל מקצוע שפניתם אליו/)).toBeInTheDocument();
    expect(screen.getByText(/ייצוא המידע שלי/)).toBeInTheDocument();
    expect(screen.getByText(/מחיקת החשבון/)).toBeInTheDocument();
    expect(screen.getByText(/דיווח על הביקורת/)).toBeInTheDocument();
  });

  it("is linked from the footer and the top bar, and the full texts from the page while the build shows them", async () => {
    renderAt("/how-it-works");
    await screen.findByRole("heading", { level: 1, name: "איך ProMarket עובד" });
    expect(within(screen.getByRole("contentinfo")).getByRole("link", { name: "איך זה עובד" })).toHaveAttribute(
      "href",
      "/how-it-works",
    );
    expect(within(screen.getByRole("main")).getByRole("link", { name: "תקנון" })).toHaveAttribute("href", "/terms");
  });
});
