import type { Schemas } from "@promarket/api-client";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, sampleMe } from "../../test/api";
import { signedInAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";
import { fromField, toField } from "./contactHours";

const studio = sampleMe.memberships[0]!;
const organizationId = studio.organization.id;
const base = `/api/v1/organizations/${organizationId}`;
const owner = {
  ...sampleMe,
  memberships: [{ ...studio, permissions: [...studio.permissions, "marketplace.page.edit"] }],
};

const page: Schemas["BusinessPage"] = {
  slug: "neshima",
  displayName: "נשימה מיזוג אוויר",
  about: null,
  yearsInBusiness: null,
  verificationStatus: "pending",
  listing: { listed: false, missing: ["verification"] },
  trades: [],
  cities: [],
  priceLines: [],
  pictureCount: 0,
  version: "0",
  published: true,
  pausedAt: null,
};
const contact: Schemas["BusinessContact"] = {
  phone: "+972501234567",
  showPhone: false,
  last30Days: { calls: 4, whatsApp: 2 },
};
const hours: Schemas["BusinessHours"] = {
  emergency: false,
  days: [
    { weekday: 0, ranges: [{ opens: "08:00", closes: "17:00" }] },
    { weekday: 1, ranges: [{ opens: "08:00", closes: "24:00" }] },
    ...[2, 3, 4, 5, 6].map((weekday) => ({ weekday, ranges: [] })),
  ],
};

let restore: (() => void) | undefined;
afterEach(() => restore?.());

function renderEditor(routesForApi: Record<string, unknown>, width = 1280) {
  restore = screenWidth(width);
  const api = apiStub({
    "POST /api/v1/session": owner,
    "GET /api/v1/public/trades": { items: [] },
    "GET /api/v1/public/cities": { items: [] },
    [`GET ${base}/business/verification`]: { status: "pending" },
    [`GET ${base}/business/page`]: page,
    [`GET ${base}/business/pictures`]: { items: [], maxPictures: 12 },
    [`GET ${base}`]: { id: organizationId, displayName: page.displayName, version: "5" },
    ...routesForApi,
  });
  const router = createMemoryRouter(routes, { initialEntries: ["/o/neshima/business"] });
  render(<App router={router} auth={signedInAuth()} apiUrl="https://api.test" fetch={api.fetch} />);
  return api;
}

const bodyOf = (api: ReturnType<typeof apiStub>, method: string, path: string) => {
  const index = api.requests.findIndex((r) => r.method === method && new URL(r.url).pathname === path);
  return index < 0 ? undefined : api.bodies[index];
};

describe("the contact phone and opening hours (CONTACT-1, HOURS-1)", () => {
  it("maps midnight between the API and the time field", () => {
    expect(toField("24:00")).toBe("00:00");
    expect(fromField("00:00")).toBe("24:00");
    expect(fromField("17:30")).toBe("17:30");
  });

  it.each([360, 1280])("saves the phone with the switch and shows the 30-day counts at %i px", async (width) => {
    const api = renderEditor(
      {
        [`GET ${base}/business/contact`]: contact,
        [`GET ${base}/business/hours`]: hours,
        [`PUT ${base}/business/contact`]: { ...contact, showPhone: true },
      },
      width,
    );
    const section = await screen.findByRole("region", { name: "טלפון ליצירת קשר" });
    expect(within(section).getByTestId("click-counts")).toHaveTextContent("4 לחיצות על התקשרו, 2 על WhatsApp");
    await userEvent.click(within(section).getByRole("switch", { name: "הצגת הטלפון בדף העסק" }));
    await userEvent.click(within(section).getByRole("button", { name: "שמירת פרטי הקשר" }));
    await waitFor(() => expect(bodyOf(api, "PUT", `${base}/business/contact`)).toBeDefined());
    expect(bodyOf(api, "PUT", `${base}/business/contact`)).toEqual({ phone: "0501234567", showPhone: true });
  });

  it("refuses the switch without a phone and a phone that is not a number", async () => {
    const api = renderEditor({
      [`GET ${base}/business/contact`]: { ...contact, phone: null },
      [`GET ${base}/business/hours`]: hours,
    });
    const section = await screen.findByRole("region", { name: "טלפון ליצירת קשר" });
    await userEvent.click(within(section).getByRole("switch", { name: "הצגת הטלפון בדף העסק" }));
    await userEvent.click(within(section).getByRole("button", { name: "שמירת פרטי הקשר" }));
    expect(within(section).getByText("כדי להציג את הכפתורים, הזינו מספר")).toBeInTheDocument();
    await userEvent.type(within(section).getByRole("textbox", { name: /מספר הטלפון/ }), "abc");
    await userEvent.click(within(section).getByRole("button", { name: "שמירת פרטי הקשר" }));
    expect(within(section).getByText(/מספר טלפון ישראלי/)).toBeInTheDocument();
    expect(api.requests.some((r) => r.method === "PUT")).toBe(false);
  });

  it("edits the week: add a range, remove another, flag emergency, and send all seven days", async () => {
    const api = renderEditor({
      [`GET ${base}/business/contact`]: contact,
      [`GET ${base}/business/hours`]: hours,
      [`PUT ${base}/business/hours`]: { ...hours, emergency: true },
    });
    const section = await screen.findByRole("region", { name: "שעות פעילות" });
    expect(within(section).getByRole("combobox", { name: "שני, סגירה" })).toHaveValue("00:00");
    await userEvent.click(within(section).getByRole("button", { name: "הוספת טווח שעות בשלישי" }));
    await userEvent.click(within(section).getByRole("button", { name: "הסרת טווח 1 בראשון" }));
    await userEvent.click(within(section).getByRole("switch", { name: "שירות חירום 24/7" }));
    await userEvent.click(within(section).getByRole("button", { name: "שמירת שעות הפעילות" }));

    await waitFor(() => expect(bodyOf(api, "PUT", `${base}/business/hours`)).toBeDefined());
    const body = bodyOf(api, "PUT", `${base}/business/hours`) as Schemas["SetBusinessHoursRequest"];
    expect(body.emergency).toBe(true);
    expect(body.days).toHaveLength(7);
    expect(body.days![0]!.ranges).toEqual([]);
    expect(body.days![1]!.ranges).toEqual([{ opens: "08:00", closes: "24:00" }]);
    expect(body.days![2]!.ranges).toEqual([{ opens: "08:00", closes: "17:00" }]);
  });

  it("does not send a range that closes before it opens", async () => {
    const api = renderEditor({
      [`GET ${base}/business/contact`]: contact,
      [`GET ${base}/business/hours`]: {
        ...hours,
        days: hours.days.map((d) => (d.weekday === 0 ? { ...d, ranges: [{ opens: "18:00", closes: "09:00" }] } : d)),
      },
    });
    const section = await screen.findByRole("region", { name: "שעות פעילות" });
    await userEvent.click(within(section).getByRole("button", { name: "שמירת שעות הפעילות" }));
    expect(within(section).getByText("יש טווח שעות שלא מלא או לא תקין")).toBeInTheDocument();
    expect(api.requests.some((r) => r.method === "PUT")).toBe(false);
  });
});
