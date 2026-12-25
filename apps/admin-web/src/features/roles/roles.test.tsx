import { render, screen, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, sampleMe } from "../../test/api";
import { signedInAuth } from "../../test/auth";

const studio = sampleMe.memberships[0]!;

/** The Team plan: more than an owner and two helpers (docs/53 section 2). */
const teamMe = { ...sampleMe, memberships: [{ ...studio, entitlements: { "staff.max": 6 } }] };

const roles = {
  items: [
    {
      id: "00000000-0000-7000-8000-000000000001",
      key: "owner",
      displayName: "בעלים",
      isSystem: true,
      permissions: ["organization.view", "ownership.transfer"],
    },
    {
      id: "00000000-0000-7000-8000-000000000004",
      key: "client",
      displayName: "לקוח",
      isSystem: true,
      permissions: ["organization.view", "future.permission"],
    },
  ],
};

describe("roles", () => {
  it("lists each role with its permissions in Hebrew, and marks the caller's own", async () => {
    const api = apiStub({
      "POST /api/v1/session": teamMe,
      [`GET /api/v1/organizations/${studio.organization.id}/roles`]: roles,
    });
    render(
      <App
        router={createMemoryRouter(routes, { initialEntries: ["/o/neshima/roles"] })}
        auth={signedInAuth()}
        apiUrl="https://api.test"
        fetch={api.fetch}
      />,
    );

    const owner = await screen.findByRole("region", { name: "בעלים" });
    expect(within(owner).getByText("התפקיד שלך")).toBeInTheDocument();
    expect(within(owner).getByRole("list", { name: "ההרשאות של בעלים" })).toHaveTextContent("העברת הבעלות על העסק");

    const client = screen.getByRole("region", { name: "לקוח" });
    expect(within(client).queryByText("התפקיד שלך")).not.toBeInTheDocument();
    expect(within(client).getByText("future.permission")).toBeInTheDocument();
    expect(
      within(owner)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["צפייה בפרטי העסק", "העברת הבעלות על העסק"]);
    expect(screen.getByRole("link", { name: "תפקידים" })).toHaveAttribute("aria-current", "page");
  });

  it("leaves roles out of the menu on a plan without a team, keeping the page reachable", async () => {
    const api = apiStub({
      "POST /api/v1/session": { ...sampleMe, memberships: [{ ...studio, entitlements: { "staff.max": 3 } }] },
      [`GET /api/v1/organizations/${studio.organization.id}/roles`]: roles,
    });
    render(
      <App
        router={createMemoryRouter(routes, { initialEntries: ["/o/neshima/roles"] })}
        auth={signedInAuth()}
        apiUrl="https://api.test"
        fetch={api.fetch}
      />,
    );
    expect(await screen.findByRole("region", { name: "בעלים" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "תפקידים" })).not.toBeInTheDocument();
  });
});
