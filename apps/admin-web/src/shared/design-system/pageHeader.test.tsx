import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import { describe, expect, it } from "vitest";
import { PageHeader } from "./index";

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

const page = (
  <>
    <PageHeader
      back="/home"
      eyebrow="העסק"
      title="יומן פעולות"
      description="מי עשה מה"
      actions={<button>פעולה</button>}
    />
    <Where />
  </>
);

describe("PageHeader", () => {
  it("shows the title, the line under it and the actions", () => {
    const router = createMemoryRouter([{ path: "*", element: page }], { initialEntries: ["/audit"] });
    render(<RouterProvider router={router} />);
    expect(screen.getByRole("heading", { level: 1, name: "יומן פעולות" })).toBeInTheDocument();
    expect(screen.getByText("מי עשה מה")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "פעולה" })).toBeInTheDocument();
  });

  it("goes back to where the person came from", async () => {
    const router = createMemoryRouter([{ path: "*", element: page }], {
      initialEntries: ["/people", "/audit"],
      initialIndex: 1,
    });
    render(<RouterProvider router={router} />);
    await userEvent.click(screen.getByRole("button", { name: "חזרה" }));
    expect(await screen.findByText("/people")).toBeInTheDocument();
  });

  it("opens the fallback page when this tab has no earlier page", async () => {
    const router = createMemoryRouter([{ path: "*", element: page }], { initialEntries: ["/audit"] });
    render(<RouterProvider router={router} />);
    await userEvent.click(screen.getByRole("button", { name: "חזרה" }));
    expect(await screen.findByText("/home")).toBeInTheDocument();
  });

  it("has no back button without a fallback", () => {
    const router = createMemoryRouter([{ path: "*", element: <PageHeader title="הצוות" /> }]);
    render(<RouterProvider router={router} />);
    expect(screen.queryByRole("button", { name: "חזרה" })).not.toBeInTheDocument();
  });
});
