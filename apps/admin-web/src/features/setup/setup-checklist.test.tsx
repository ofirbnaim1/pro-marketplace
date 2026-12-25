import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, membershipAs, sampleMe } from "../../test/api";
import { signedInAuth } from "../../test/auth";

const studio = sampleMe.memberships[0]!;
const org = `/api/v1/organizations/${studio.organization.id}`;

/** A studio fresh from sign-up: nothing but its details. */
const empty = {
  [`GET ${org}/members`]: { items: [], nextBefore: null },
  [`GET ${org}`]: { ...studio.organization, timeZone: "Asia/Jerusalem", joinLinkEnabled: false, version: "1" },
  [`GET ${org}/people`]: { items: [], nextBefore: null },
};

/** Half way: the join link on. */
const half = {
  ...empty,
  [`GET ${org}`]: { ...studio.organization, timeZone: "Asia/Jerusalem", joinLinkEnabled: true, version: "2" },
};

const done = {
  ...half,
  [`GET ${org}/people`]: { items: [{ id: "x1" }], nextBefore: null },
};

function renderAs(role: "owner" | "staff", api: Record<string, unknown>) {
  const me = { ...sampleMe, memberships: [membershipAs(role)] };
  const stub = apiStub({ "POST /api/v1/session": me, ...api });
  const router = createMemoryRouter(routes, { initialEntries: ["/o/neshima"] });
  render(<App router={router} auth={signedInAuth()} apiUrl="https://api.test" fetch={stub.fetch} />);
  return stub;
}

const checklist = () => screen.findByRole("region", { name: "מכינים את העסק" });
const titles = (region: HTMLElement) =>
  within(within(region).getByRole("list", { name: "שלבי ההכנה" }))
    .getAllByRole("listitem")
    .map((item) => item.querySelector(".tp-row__title")?.textContent);

describe("the owner's setup checklist", () => {
  it("starts a new business at one of three, with every step linking to its screen", async () => {
    renderAs("owner", empty);
    const region = await checklist();
    expect(within(region).getByText("1 מתוך 3 שלבים. הבא בתור: קישור הצטרפות.")).toBeInTheDocument();
    expect(within(region).getByRole("progressbar", { name: "ההתקדמות בהכנת העסק" })).toHaveAttribute(
      "aria-valuenow",
      "1",
    );
    // The join link before the people it brings; the studio app's brand step left with SR-7.
    expect(titles(region)).toEqual(["קישור הצטרפות", "לקוחות", "פרטי העסק"]);
    expect(within(region).queryByText("לוגו וצבעים")).not.toBeInTheDocument();
    expect(within(region).getByRole("link", { name: /^קישור הצטרפות/ })).toHaveAttribute(
      "href",
      "/o/neshima/invitations",
    );
    expect(within(region).getByRole("link", { name: /^לקוחות/ })).toHaveAttribute("href", "/o/neshima/people/import");
  });

  it("puts what is left first and marks what is done", async () => {
    renderAs("owner", half);
    const region = await checklist();
    expect(within(region).getByText("2 מתוך 3 שלבים. הבא בתור: לקוחות.")).toBeInTheDocument();
    expect(titles(region)).toEqual(["לקוחות", "פרטי העסק", "קישור הצטרפות"]);
    expect(within(region).getAllByText("בוצע")).toHaveLength(2);
  });

  it("hides when every step is done", async () => {
    const stub = renderAs("owner", done);
    await screen.findByRole("heading", { name: "הצוות" });
    await waitFor(() => expect(stub.requests.some((r) => new URL(r.url).pathname.endsWith("/people"))).toBe(true));
    expect(screen.queryByRole("region", { name: "מכינים את העסק" })).not.toBeInTheDocument();
  });

  it("closes for good in this browser when the owner dismisses it", async () => {
    renderAs("owner", empty);
    await userEvent.click(within(await checklist()).getByRole("button", { name: "סגירת רשימת ההכנה" }));
    expect(screen.queryByRole("region", { name: "מכינים את העסק" })).not.toBeInTheDocument();
    expect(window.localStorage.getItem(`promarket.setup-checklist.dismissed.${studio.organization.id}`)).toBe("1");
  });

  it("stays out of the way when a read fails", async () => {
    const { [`GET ${org}/people`]: _people, ...withoutPeople } = empty;
    renderAs("owner", withoutPeople);
    await screen.findByRole("heading", { name: "הצוות" });
    await waitFor(() => expect(screen.queryByRole("region", { name: "מכינים את העסק" })).not.toBeInTheDocument());
  });

  it("is not shown to staff", async () => {
    const stub = renderAs("staff", empty);
    await screen.findByRole("heading", { name: "הצוות" });
    expect(screen.queryByRole("region", { name: "מכינים את העסק" })).not.toBeInTheDocument();
    expect(stub.requests.some((r) => new URL(r.url).pathname.endsWith("/brand"))).toBe(false);
  });
});
