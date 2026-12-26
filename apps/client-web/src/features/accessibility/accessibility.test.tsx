import { fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { apiStub } from "../../test/api";
import { signedOutAuth } from "../../test/auth";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { Field, Input } from "../../shared/design-system";

// A11Y-1 (IS 5568): the statement is public, every page ends with its link, and the skip link comes first.
describe("accessibility statement and site chrome", () => {
  function renderAt(url: string) {
    const router = createMemoryRouter(routes, { initialEntries: [url] });
    render(<App router={router} auth={signedOutAuth()} apiUrl="https://api.test" fetch={apiStub({}).fetch} />);
  }

  it("shows the statement to a visitor, with the coordinator's contact to fill in", async () => {
    renderAt("/accessibility");
    expect(await screen.findByRole("heading", { level: 1, name: "הצהרת נגישות" })).toBeInTheDocument();
    expect(screen.getByText(/5568/)).toBeInTheDocument();
    expect(screen.getByText(/\[שם רכז הנגישות\]/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "פנייה לרכז הנגישות" })).toBeInTheDocument();
  });

  it("links the statement from the footer and puts the skip link first", async () => {
    renderAt("/accessibility");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByRole("contentinfo")).toContainElement(screen.getByRole("link", { name: "הצהרת נגישות" }));
    expect(screen.getByRole("link", { name: "הצהרת נגישות" })).toHaveAttribute("href", "/accessibility");
    const links = screen.getAllByRole("link");
    expect(links[0]).toHaveTextContent("דילוג לתוכן הראשי");
  });

  it("moves focus to the main content from the skip link", async () => {
    renderAt("/accessibility");
    const main = (await screen.findByRole("heading", { level: 1 })).closest("main")!;
    expect(main).toHaveAttribute("id", "main");
    fireEvent.click(screen.getByRole("link", { name: "דילוג לתוכן הראשי" }));
    expect(main).toHaveFocus();
  });
});

describe("Field errors (WCAG 3.3.1, 4.1.3)", () => {
  it("announces an error and ties it to the control; a hint is not an alert", () => {
    const { rerender } = render(
      <Field label="עיר" help="לא חובה">
        <Input />
      </Field>,
    );
    expect(screen.queryByRole("alert")).toBeNull();
    rerender(
      <Field label="עיר" error="בחרו עיר.">
        <Input />
      </Field>,
    );
    const input = screen.getByRole("textbox", { name: "עיר" });
    expect(screen.getByRole("alert")).toHaveTextContent("בחרו עיר.");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("בחרו עיר.");
  });
});
