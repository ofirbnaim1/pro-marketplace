import type { Schemas } from "@promarket/api-client";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, problem, sampleMe, signedInRoutes } from "../../test/api";
import { signedInAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";

// A marketplace customer: a verified phone, no membership.
const customer = { ...sampleMe, phone: "+972502345678", phoneVerified: true, memberships: [] };

const consent = (patch: Partial<Schemas["WhatsAppConsent"]> = {}): Schemas["WhatsAppConsent"] => ({
  available: true,
  granted: false,
  phoneVerified: true,
  phone: "050-***-5678",
  grantedAt: null,
  textVersion: "wa-2026-12-25",
  ...patch,
});

const business: Schemas["PublicBusiness"] = {
  slug: "mizug-hasharon",
  displayName: "מיזוג השרון",
  about: null,
  yearsInBusiness: null,
  verified: true,
  trades: [{ id: "00000000-0000-7000-8000-00000000c001", slug: "mizug-avir", name: "מיזוג אוויר", licensed: false }],
  cities: [{ id: "00000000-0000-7000-8000-00000000d001", slug: "raanana", name: "רעננה", area: "sharon" }],
  priceLines: [],
  pictures: [],
  rating: { count: 0, overall: null, quality: null, price: null, time: null, attitude: null },
  responseMinutes: null,
  phone: null,
  emergency: false,
  hours: null,
};

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
  sessionStorage.clear();
});

function renderAt(path: string, api: Record<string, unknown>, width = 360) {
  restore = screenWidth(width);
  const stub = apiStub({ ...signedInRoutes, "POST /api/v1/session": customer, ...api });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <div dir="rtl">
      <App router={router} auth={signedInAuth()} apiUrl="https://api.test" fetch={stub.fetch} />
    </div>,
  );
  return { stub, router };
}

const accountPreferences = {
  "GET /api/v1/me/notification-preferences": { inquiryRepliesPush: true, reviewRequestsPush: true, version: "0" },
  "GET /api/v1/me/push-subscriptions": { items: [] },
};

describe("WhatsApp updates (M-7)", () => {
  it.each([360, 1280])(
    "offers an unticked opt-in on the contact form and sends it only when ticked, at %i px",
    async (width) => {
      sessionStorage.setItem(
        "promarket.inquiry-draft.mizug-hasharon",
        JSON.stringify({ cityId: business.cities[0]!.id, description: "המזגן בסלון מטפטף מים", urgency: "this_week" }),
      );
      const id = "0199e5a1-0000-7000-8000-00000000a001";
      const { stub, router } = renderAt(
        "/p/mizug-hasharon/contact",
        {
          "GET /api/v1/public/businesses/mizug-hasharon": business,
          "GET /api/v1/me/whatsapp-consent": consent(),
          "POST /api/v1/me/inquiries": json({ id }, 201),
        },
        width,
      );
      const box = await screen.findByRole("checkbox", { name: "עדכונים על הפנייה בוואטסאפ" });
      expect(box).not.toBeChecked();
      expect(box).toHaveAccessibleDescription(/050-\*\*\*-5678/);
      await userEvent.click(box);
      await userEvent.click(screen.getByRole("button", { name: "שליחת הפנייה" }));
      await waitFor(() => expect(router.state.location.pathname).toBe(`/me/inquiries/${id}`));
      expect(stub.bodies).toContainEqual(
        expect.objectContaining({ businessSlug: "mizug-hasharon", whatsAppOptIn: true }),
      );
    },
  );

  it("does not offer it where WhatsApp is off, or to an account that already opted in", async () => {
    sessionStorage.setItem(
      "promarket.inquiry-draft.mizug-hasharon",
      JSON.stringify({ cityId: business.cities[0]!.id, description: "המזגן בסלון מטפטף מים", urgency: "this_week" }),
    );
    const { stub } = renderAt("/p/mizug-hasharon/contact", {
      "GET /api/v1/public/businesses/mizug-hasharon": business,
      "GET /api/v1/me/whatsapp-consent": consent({ available: false }),
    });
    expect(await screen.findByRole("button", { name: "שליחת הפנייה" })).toBeInTheDocument();
    await waitFor(() => expect(stub.requests.some((r) => r.url.endsWith("/me/whatsapp-consent"))).toBe(true));
    expect(screen.queryByRole("checkbox", { name: /וואטסאפ/ })).not.toBeInTheDocument();
  });

  it("switches WhatsApp on and off in the notification settings", async () => {
    const { stub } = renderAt("/me/notifications", {
      ...accountPreferences,
      "GET /api/v1/me/whatsapp-consent": consent(),
      "PUT /api/v1/me/whatsapp-consent": consent({ granted: true, grantedAt: "2026-12-25T10:00:00Z" }),
    });
    const toggle = await screen.findByRole("switch", { name: "עדכונים בוואטסאפ" });
    expect(toggle).not.toBeChecked();
    expect(toggle).toHaveAccessibleDescription(/„הסר”/);
    await userEvent.click(toggle);
    await waitFor(() => expect(screen.getByRole("switch", { name: "עדכונים בוואטסאפ" })).toBeChecked());
    expect(stub.bodies).toContainEqual({ granted: true, source: "customer_settings" });
    expect(await screen.findByText("עדכונים בוואטסאפ הופעלו")).toBeInTheDocument();
  });

  it("explains that a verified phone is needed, and hides everything where WhatsApp is off", async () => {
    renderAt("/me/notifications", {
      ...accountPreferences,
      "GET /api/v1/me/whatsapp-consent": consent({ phoneVerified: false, phone: null }),
    });
    expect(await screen.findByText(/צריך להתחבר עם מספר נייד מאומת/)).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "עדכונים בוואטסאפ" })).not.toBeInTheDocument();
  });

  it("says when saving failed", async () => {
    renderAt("/me/notifications", {
      ...accountPreferences,
      "GET /api/v1/me/whatsapp-consent": consent(),
      "PUT /api/v1/me/whatsapp-consent": problem(400, "whatsapp.phone_required"),
    });
    await userEvent.click(await screen.findByRole("switch", { name: "עדכונים בוואטסאפ" }));
    expect(await screen.findByRole("switch", { name: "עדכונים בוואטסאפ" })).not.toBeChecked();
    await waitFor(() => expect(document.body).toHaveTextContent(/השמירה נכשלה|נייד/));
  });
});
