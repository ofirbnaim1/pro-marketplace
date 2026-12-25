import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, membershipAs, problem, sampleMe } from "../../test/api";
import { memoryStorage, signedInAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";

const studio = sampleMe.memberships[0]!;
const base = `/api/v1/organizations/${studio.organization.id}`;
const organization = {
  ...studio.organization,
  countryCode: "IL",
  defaultLocale: "he-IL",
  timeZone: "Asia/Jerusalem",
  currencyCode: "ILS",
  joinLinkEnabled: true,
  createdAt: "2026-10-01T08:00:00Z",
  version: "3",
};

function renderSettings(exportBusiness: unknown, { canExport = true, auth = signedInAuth() } = {}) {
  const owner = membershipAs("owner");
  const membership = canExport ? { ...owner, permissions: [...owner.permissions, "business.export"] } : owner;
  const api = apiStub({
    "POST /api/v1/session": { ...sampleMe, memberships: [membership] },
    [`GET ${base}`]: organization,
    [`GET ${base}/business/export`]: exportBusiness,
  });
  const router = createMemoryRouter(routes, { initialEntries: ["/o/neshima/settings"] });
  render(<App router={router} auth={auth} apiUrl="https://api.test" fetch={api.fetch} />);
  return { api, router };
}

let restoreWidth: (() => void) | null = null;
afterEach(() => {
  restoreWidth?.();
  restoreWidth = null;
  vi.restoreAllMocks();
});

describe("ייצוא נתוני העסק (PRIV-1)", () => {
  it.each([360, 1280])("downloads the business's data as one JSON file for its owner, at %i px", async (width) => {
    restoreWidth = screenWidth(width);
    const createObjectURL = vi.fn(() => "blob:test");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const { api } = renderSettings(() => json({ exportedAt: "2026-12-25T08:00:00Z", business: {} }));

    const section = await screen.findByRole("region", { name: "ייצוא נתוני העסק" });
    expect(section).toHaveTextContent("יש בו פרטים אישיים של לקוחות");
    await userEvent.click(screen.getByRole("button", { name: "ייצוא נתוני העסק" }));

    expect(await screen.findByText(/הקובץ ירד/)).toBeInTheDocument();
    expect(api.requests.some((r) => r.method === "GET" && r.url.endsWith(`${base}/business/export`))).toBe(true);
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
  });

  it("is not offered without business.export", async () => {
    renderSettings(json({}), { canExport: false });
    await screen.findByRole("textbox", { name: /שם העסק/ });
    expect(screen.queryByRole("region", { name: "ייצוא נתוני העסק" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "ייצוא נתוני העסק" })).not.toBeInTheDocument();
  });

  it("explains a step-up in Hebrew and offers to sign in again", async () => {
    const redirect = vi.fn();
    renderSettings(problem(401, "auth.step_up_required"), {
      auth: signedInAuth({ redirect, flowStorage: memoryStorage() }),
    });

    await userEvent.click(await screen.findByRole("button", { name: "ייצוא נתוני העסק" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("אפשר לייצא רק זמן קצר אחרי כניסה לחשבון");
    await userEvent.click(screen.getByRole("button", { name: "התחברות מחדש" }));
    await waitFor(() => expect(redirect).toHaveBeenCalledOnce());
    expect(String(redirect.mock.calls[0]![0])).toContain("/logout");
  });
});
