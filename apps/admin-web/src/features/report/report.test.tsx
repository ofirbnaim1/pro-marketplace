import type { Schemas } from "@promarket/api-client";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, problem, sampleMe } from "../../test/api";
import { signedInAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";
import { adviceFor, minutesChange, minutesText, monthLabel, monthOptions, percentChange, pointsChange } from "./report";

const studio = sampleMe.memberships[0]!;
const reportPath = `/api/v1/organizations/${studio.organization.id}/business/report`;
const owner = {
  ...sampleMe,
  memberships: [{ ...studio, permissions: [...studio.permissions, "marketplace.page.edit"] }],
};

const stats = (over: Partial<Schemas["BusinessMonthStats"]> = {}): Schemas["BusinessMonthStats"] => ({
  pageViews: 120,
  contactStarts: 12,
  inquiries: 8,
  inquiriesWon: 3,
  firstReplyMinutes: 25,
  newReviews: 2,
  ratingAverage: 4.5,
  ...over,
});

const report = (over: Partial<Schemas["BusinessReport"]> = {}): Schemas["BusinessReport"] => ({
  month: "2026-11",
  previousMonth: "2026-10",
  current: stats(),
  previous: stats({ pageViews: 100, contactStarts: 0, inquiries: 10, firstReplyMinutes: 50, ratingAverage: 4.2 }),
  overall: { average: 4.6, count: 9 },
  ...over,
});

let restore: (() => void) | undefined;
afterEach(() => restore?.());

function renderAt(url: string, routesForApi: Record<string, unknown>, width = 1280) {
  restore = screenWidth(width);
  const api = apiStub({ "POST /api/v1/session": owner, ...routesForApi });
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

describe("the report's math", () => {
  it("compares a count with the month before, and has nothing to say against zero", () => {
    expect(percentChange(120, 100)).toEqual({ delta: 20, unit: "%" });
    expect(percentChange(5, 10)).toEqual({ delta: -50, unit: "%" });
    expect(percentChange(7, 7)).toEqual({ delta: 0, unit: "%" });
    expect(percentChange(4, 0)).toBeNull();
  });

  it("compares a score in points and a reply time in percent, and needs both months", () => {
    expect(pointsChange(4.5, 4.2)).toEqual({ delta: 0.3, unit: "" });
    expect(pointsChange(null, 4.2)).toBeNull();
    expect(minutesChange(25, 50)).toEqual({ delta: -50, unit: "%" });
    expect(minutesChange(25, null)).toBeNull();
  });

  it("writes minutes in words", () => {
    expect(minutesText(null)).toBe("—");
    expect(minutesText(45)).toBe("45 דק׳");
    expect(minutesText(60)).toBe("שעה");
    expect(minutesText(150)).toBe("2 שעות ו־30 דק׳");
  });

  it("offers this month and the twelve before it, newest first, across the year end", () => {
    const options = monthOptions(new Date(2027, 1, 10));
    expect(options).toHaveLength(13);
    expect(options[0]).toBe("2027-02");
    expect(options[2]).toBe("2026-12");
    expect(options[12]).toBe("2026-02");
    expect(monthLabel("2026-12")).toContain("2026");
  });
});

describe("the report's advice", () => {
  it("tells a slow business to answer faster, and a quiet one to ask for reviews", () => {
    const lines = adviceFor(report({ current: stats({ firstReplyMinutes: 180, newReviews: 0 }) }), true);
    expect(lines.map((l) => l.id)).toEqual(["slow-reply", "no-reviews"]);
    expect(lines[0]!.text).toContain("3 שעות");
    expect(lines[1]).toMatchObject({ to: "reviews" });
  });

  it("notices inquiries nobody answered, and visitors who do not contact", () => {
    const lines = adviceFor(
      report({ current: stats({ firstReplyMinutes: null, pageViews: 200, contactStarts: 3 }) }),
      true,
    );
    expect(lines.map((l) => l.id)).toEqual(["unanswered", "few-contacts"]);
  });

  it("says nothing when the month went well, and no verdict on a month in progress", () => {
    expect(adviceFor(report(), true)).toEqual([]);
    expect(adviceFor(report({ current: stats({ newReviews: 0, pageViews: 0, inquiriesWon: 0 }) }), false)).toEqual([]);
  });

  it("never gives more than three lines", () => {
    const weak = stats({ firstReplyMinutes: 300, newReviews: 0, pageViews: 100, contactStarts: 1 });
    expect(adviceFor(report({ current: weak }), true).length).toBeLessThanOrEqual(3);
  });
});

describe("the monthly report screen (GROW-1)", () => {
  it.each([360, 1280])(
    "shows the month's tiles with their change and the advice, and opens another month, at %i px",
    async (width) => {
      const api = renderAt(
        "/o/neshima/report",
        {
          [`GET ${reportPath}`]: () => json(report({ current: stats({ firstReplyMinutes: 180, newReviews: 0 }) })),
        },
        width,
      );
      expect(await screen.findByRole("heading", { level: 1, name: "דוח חודשי" })).toBeInTheDocument();

      const views = (await screen.findByText("צפיות בדף העסק")).closest(".tp-kpi") as HTMLElement;
      expect(within(views).getByText("120")).toBeInTheDocument();
      expect(within(views).getByText(/עלייה של/)).toHaveTextContent("20%");
      // Against zero last month there is no percentage to give.
      const contacts = screen.getByText("התחילו ליצור קשר").closest(".tp-kpi") as HTMLElement;
      expect(within(contacts).getByText(/אין נתון ב/)).toBeInTheDocument();
      // A faster reply is good news and a lower number.
      const reply = screen.getByText("זמן מענה ראשון (חציון)").closest(".tp-kpi") as HTMLElement;
      expect(within(reply).getByText("3 שעות")).toBeInTheDocument();

      const advice = screen.getByRole("region", { name: "מה כדאי לשפר" });
      expect(within(advice).getByText(/זמן המענה הראשון שלכם/)).toBeInTheDocument();
      expect(within(advice).getByRole("link", { name: "לבקשות ביקורת" })).toHaveAttribute("href", "/o/neshima/reviews");
      expect(screen.getByRole("status")).toHaveTextContent("החודש עוד לא נגמר");

      // The month picker asks the API for the month chosen.
      const select = screen.getByRole("combobox", { name: "חודש" });
      const older = (select as HTMLSelectElement).options[2]!.value;
      await userEvent.selectOptions(select, older);
      await waitFor(() => expect(api.requests.some((r) => r.url.includes(`month=${older}`))).toBe(true));
      expect(screen.queryByText("החודש עוד לא נגמר")).not.toBeInTheDocument();
    },
    20_000,
  );

  it("says so when the plan has no report", async () => {
    renderAt("/o/neshima/report", {
      [`GET ${reportPath}`]: () => problem(403, "entitlement.not_included"),
    });
    expect(await screen.findByText("הדוח החודשי לא כלול במסלול שלך")).toBeInTheDocument();
  });

  it("is in the console menu for the owner", async () => {
    renderAt("/o/neshima/report", { [`GET ${reportPath}`]: () => json(report()) });
    expect((await screen.findAllByRole("link", { name: /דוח חודשי/ })).length).toBeGreaterThan(0);
  });
});
