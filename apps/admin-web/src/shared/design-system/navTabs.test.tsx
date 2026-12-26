import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { Field, NavTabs, Textarea } from "./index";

describe("NavTabs", () => {
  it("is a navigation of links and marks the current page as the selected tab", () => {
    const router = createMemoryRouter(
      [
        {
          path: "*",
          element: (
            <NavTabs
              label="תפעול"
              tabs={[
                { to: "/operator/verifications", label: "אימות עסקים" },
                { to: "/operator/subscriptions", label: "מנויים" },
              ]}
            />
          ),
        },
      ],
      { initialEntries: ["/operator/subscriptions"] },
    );
    render(<RouterProvider router={router} />);
    const nav = screen.getByRole("navigation", { name: "תפעול" });
    expect(nav).toHaveClass("tp-tabs");
    expect(screen.getByRole("link", { name: "מנויים" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "אימות עסקים" })).not.toHaveAttribute("aria-current");
  });
});

describe("Textarea growTo", () => {
  it("keeps its rows and takes the grow class", () => {
    render(
      <Field label="הודעה">
        <Textarea rows={2} growTo={160} defaultValue="שלום" />
      </Field>,
    );
    const box = screen.getByRole("textbox", { name: "הודעה" });
    expect(box).toHaveAttribute("rows", "2");
    expect(box).toHaveClass("tp-textarea", "tp-textarea--grow");
  });
});
