import type { Schemas } from "@promarket/api-client";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, membershipAs, sampleMe } from "../../test/api";
import { signedInAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";

const studio = sampleMe.memberships[0]!;
const base = `/api/v1/organizations/${studio.organization.id}`;

const consent = (patch: Partial<Schemas["WhatsAppConsent"]> = {}): Schemas["WhatsAppConsent"] => ({
  available: true,
  granted: false,
  phoneVerified: true,
  phone: "054-***-2233",
  grantedAt: null,
  textVersion: "wa-2026-12-25",
  ...patch,
});

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
});

function renderAt(routesForApi: Record<string, unknown>, role: "owner" | "staff" = "owner", width = 360) {
  restore = screenWidth(width);
  const me = { ...sampleMe, memberships: [membershipAs(role)] };
  const api = apiStub({
    "POST /api/v1/session": me,
    [`GET ${base}/notification-settings`]: {
      quietHours: { startsLocal: "22:00", endsLocal: "08:00" },
      reminders: {
        classTomorrow: { enabled: true, sendAtLocal: "18:00" },
        classSoon: { enabled: true, hoursBefore: 2 },
        passEnding: { enabled: true, daysBefore: 7 },
        entriesLow: { enabled: true, entriesLeft: 1 },
      },
      timeZone: "Asia/Jerusalem",
      version: "5",
    },
    ...routesForApi,
  });
  render(
    <App
      router={createMemoryRouter(routes, { initialEntries: ["/o/neshima/settings"] })}
      auth={signedInAuth()}
      apiUrl="https://api.test"
      fetch={api.fetch}
    />,
  );
  return api;
}

describe("WhatsApp for new inquiries (M-7)", () => {
  it.each([
    [360, "owner"],
    [1280, "staff"],
  ] as const)("lets the person switch it on for themselves, at %i px as %s", async (width, role) => {
    const api = renderAt(
      {
        "GET /api/v1/me/whatsapp-consent": consent(),
        "PUT /api/v1/me/whatsapp-consent": consent({ granted: true, grantedAt: "2026-12-25T10:00:00Z" }),
      },
      role,
      width,
    );
    const card = await screen.findByRole("region", { name: "WhatsApp" });
    const toggle = within(card).getByRole("switch", { name: "הודעה ב־WhatsApp על כל פנייה חדשה" });
    expect(toggle).not.toBeChecked();
    expect(toggle).toHaveAccessibleDescription(/054-\*\*\*-2233/);
    await userEvent.click(toggle);
    await waitFor(() => expect(within(card).getByRole("switch")).toBeChecked());
    expect(api.bodies).toContainEqual({ granted: true, source: "console_settings" });
  });

  it("asks for a verified phone first", async () => {
    renderAt({ "GET /api/v1/me/whatsapp-consent": consent({ phoneVerified: false, phone: null }) });
    const card = await screen.findByRole("region", { name: "WhatsApp" });
    expect(card).toHaveTextContent("התחברו עם מספר נייד מאומת");
    expect(within(card).queryByRole("switch")).not.toBeInTheDocument();
  });

  it("shows nothing where WhatsApp is off", async () => {
    renderAt({ "GET /api/v1/me/whatsapp-consent": consent({ available: false }) });
    expect(await screen.findByRole("region", { name: "התראות" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "WhatsApp" })).not.toBeInTheDocument();
  });
});
