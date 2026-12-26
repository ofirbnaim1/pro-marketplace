import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, membershipAs, sampleMe } from "../../test/api";
import { signedInAuth, signedInOperatorAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";

const studio = sampleMe.memberships[0]!;
const base = `/api/v1/organizations/${studio.organization.id}`;

const plan = (planKey: string, displayName: string, priceMinor: number) => ({
  id: `0199e5a1-0000-7000-8000-00000000${priceMinor.toString().padStart(4, "0")}`,
  planKey,
  displayName,
  priceMinor,
  currency: "ILS",
  interval: "month",
  entitlements: {},
});

const billing = (overrides: Record<string, unknown> = {}) => ({
  plan: plan("trial", "חודש ניסיון", 0),
  state: "trialing",
  provider: "manual",
  trialEndsAt: "2027-01-23T10:00:00Z",
  currentPeriodEnd: "2027-01-23T10:00:00Z",
  graceEndsAt: null,
  cardLast4: null,
  entitlements: {},
  version: "1",
  cancelAtPeriodEnd: false,
  pendingPlan: null,
  nextChargeAt: null,
  nextChargeMinor: null,
  creditMonths: 0,
  onlinePayments: true,
  ...overrides,
});

const choices = (change: string) => ({
  items: [
    {
      plan: plan("founders", "מייסדים", 4900),
      current: false,
      available: false,
      unavailableReason: "billing.founders_needs_area",
      change,
    },
    { plan: plan("pro", "מקצועי", 6900), current: false, available: true, unavailableReason: null, change },
  ],
});

function renderAt(url: string, routesForApi: Record<string, unknown>, role: "owner" | "admin" = "owner") {
  const me = { ...sampleMe, memberships: [membershipAs(role)] };
  const api = apiStub({ "POST /api/v1/session": me, ...routesForApi });
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(
    <App
      router={router}
      auth={signedInAuth()}
      operatorAuth={signedInOperatorAuth()}
      apiUrl="https://api.test"
      fetch={api.fetch}
    />,
  );
  return { api, router };
}

let restore: (() => void) | undefined;
afterEach(() => restore?.());

describe("the billing page", () => {
  it.each([360, 1280])("shows the trial and sends the owner to the provider's page at %ipx (D15)", async (width) => {
    restore = screenWidth(width);
    const { api, router } = renderAt("/o/neshima/billing", {
      [`GET ${base}/billing`]: billing(),
      [`GET ${base}/billing/plans`]: choices("checkout"),
      [`GET ${base}/billing/invoices`]: { items: [] },
      [`POST ${base}/billing/plan`]: {
        outcome: "checkout",
        checkoutId: "c1",
        checkoutUrl: "/pay/fake/tok-0123456789abcdef",
        billing: billing(),
      },
      "GET /api/v1/public/fake-payments/tok-0123456789abcdef": {
        businessName: "נשימה",
        planName: "מקצועי",
        amountMinor: 6900,
        currency: "ILS",
        status: "pending",
      },
    });

    const current = await screen.findByRole("region", { name: "חודש ניסיון" }, { timeout: 5000 });
    expect(current).toHaveTextContent("חודש ניסיון");
    expect(current).toHaveTextContent("23.01.2027");
    const founders = await screen.findByRole("article", { name: "מייסדים" });
    expect(within(founders).getByRole("button", { name: "בחירה ותשלום" })).toBeDisabled();
    expect(founders).toHaveTextContent("בחרו קודם ערי שירות");
    expect(screen.getByText("עוד אין תשלומים.")).toBeInTheDocument();
    // Two paid plans and no seat limit (decision P-9): every user of the business is included.
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(screen.getByRole("article", { name: "מקצועי" })).toHaveTextContent("בלי הגבלה על מספר החברים");
    expect(screen.queryByText(/אנשי צוות/)).not.toBeInTheDocument();

    await userEvent.click(
      within(screen.getByRole("article", { name: "מקצועי" })).getByRole("button", { name: "בחירה ותשלום" }),
    );

    await waitFor(() => expect(router.state.location.pathname).toBe("/pay/fake/tok-0123456789abcdef"));
    const sent = api.requests.findIndex((r) => r.method === "POST" && r.url.endsWith("/billing/plan"));
    expect(api.bodies[sent]).toEqual({ planKey: "pro" });
    expect(await screen.findByRole("heading", { name: "תשלום מאובטח" })).toBeInTheDocument();
  });

  it("confirms an upgrade, shows the history, and cancels at the period end", async () => {
    const active = billing({
      plan: plan("founders", "מייסדים", 4900),
      state: "active",
      provider: "fake",
      cardLast4: "4242",
      currentPeriodEnd: "2027-02-23T10:00:00Z",
      nextChargeAt: "2027-02-23T10:00:00Z",
      nextChargeMinor: 4900,
    });
    const { api } = renderAt("/o/neshima/billing", {
      [`GET ${base}/billing`]: active,
      [`GET ${base}/billing/plans`]: {
        items: [
          {
            plan: plan("founders", "מייסדים", 4900),
            current: true,
            available: false,
            unavailableReason: null,
            change: "current",
          },
          {
            plan: plan("pro", "מקצועי", 6900),
            current: false,
            available: true,
            unavailableReason: null,
            change: "upgrade",
          },
        ],
      },
      [`GET ${base}/billing/invoices`]: {
        items: [
          {
            id: "i1",
            number: 1001,
            kind: "subscription",
            status: "paid",
            amountMinor: 4900,
            currency: "ILS",
            planName: "מייסדים",
            periodStart: null,
            periodEnd: null,
            documentNumber: "FAKE-123456",
            documentUrl: null,
            failureCode: null,
            createdAt: "2026-12-24T10:00:00Z",
          },
        ],
      },
      [`POST ${base}/billing/plan`]: { outcome: "upgraded", checkoutId: null, checkoutUrl: null, billing: active },
      [`POST ${base}/billing/cancel`]: () => json({ ...active, cancelAtPeriodEnd: true }),
    });

    const history = await screen.findByRole("list", { name: "תשלומים" });
    expect(history).toHaveTextContent("חיוב חודשי");
    expect(history).toHaveTextContent("FAKE-123456");
    expect(await screen.findByText("כרטיס שמסתיים ב־4242")).toBeInTheDocument();

    await userEvent.click(
      within(screen.getByRole("article", { name: "מקצועי" })).getByRole("button", { name: "שדרוג עכשיו" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "לשדרג למסלול מקצועי?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "אישור" }));
    expect(await screen.findByText("שודרגתם למסלול מקצועי")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "ביטול המנוי" }));
    const cancel = await screen.findByRole("dialog", { name: "לבטל את המנוי?" });
    await userEvent.click(within(cancel).getByRole("button", { name: "ביטול המנוי" }));
    await waitFor(() =>
      expect(api.requests.some((r) => r.method === "POST" && r.url.endsWith("/billing/cancel"))).toBe(true),
    );
  });

  it("lets an admin see the subscription but not change it", async () => {
    renderAt(
      "/o/neshima/billing",
      {
        [`GET ${base}/billing`]: billing(),
        [`GET ${base}/billing/plans`]: choices("checkout"),
        [`GET ${base}/billing/invoices`]: { items: [] },
      },
      "admin",
    );
    await screen.findByRole("article", { name: "מקצועי" });
    expect(screen.queryByRole("button", { name: "בחירה ותשלום" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ביטול המנוי" })).not.toBeInTheDocument();
  });

  it("tells the owner how the provider's page ended", async () => {
    renderAt("/o/neshima/billing?checkout=c1", {
      [`GET ${base}/billing`]: billing({ state: "active", plan: plan("pro", "מקצועי", 6900) }),
      [`GET ${base}/billing/plans`]: choices("checkout"),
      [`GET ${base}/billing/invoices`]: { items: [] },
      [`GET ${base}/billing/checkouts/c1`]: {
        id: "c1",
        status: "succeeded",
        planKey: "pro",
        planName: "מקצועי",
        amountMinor: 6900,
        currency: "ILS",
        createdAt: "2026-12-24T10:00:00Z",
        completedAt: "2026-12-24T10:01:00Z",
      },
    });
    expect(await screen.findByText("התשלום התקבל. המסלול מקצועי פעיל.")).toBeInTheDocument();
  });
});

describe("the fake provider's page", () => {
  it("sends the chosen outcome and returns to the console", async () => {
    const { api, router } = renderAt("/pay/fake/tok-0123456789abcdef", {
      "GET /api/v1/public/fake-payments/tok-0123456789abcdef": {
        businessName: "נשימה",
        planName: "מקצועי",
        amountMinor: 6900,
        currency: "ILS",
        status: "pending",
      },
      "POST /api/v1/public/fake-payments/tok-0123456789abcdef": { returnUrl: "/o/neshima/billing?checkout=c1" },
      [`GET ${base}/billing`]: billing(),
      [`GET ${base}/billing/plans`]: choices("checkout"),
      [`GET ${base}/billing/invoices`]: { items: [] },
      [`GET ${base}/billing/checkouts/c1`]: {
        id: "c1",
        status: "failed",
        planKey: "pro",
        planName: "מקצועי",
        amountMinor: 6900,
        currency: "ILS",
        createdAt: "2026-12-24T10:00:00Z",
        completedAt: null,
      },
    });

    expect(await screen.findByText("מנוי ProMarket · מקצועי")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "הכרטיס נדחה" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/o/neshima/billing"));
    const sent = api.requests.findIndex((r) => r.method === "POST" && r.url.includes("/fake-payments/"));
    expect(api.bodies[sent]).toEqual({ outcome: "failed", declineRenewals: false });
    expect(await screen.findByText("התשלום נדחה. אפשר לנסות שוב עם כרטיס אחר.")).toBeInTheDocument();
  });
});

describe("the operator's subscriptions", () => {
  it("lists subscriptions and records a manual payment", async () => {
    const subscription = {
      organizationId: studio.organization.id,
      slug: "neshima",
      businessName: "נשימה מיזוג אוויר",
      planKey: "trial",
      planName: "חודש ניסיון",
      priceMinor: 0,
      state: "trialing",
      trialEndsAt: "2027-01-23T10:00:00Z",
      currentPeriodEnd: "2027-01-23T10:00:00Z",
      graceEndsAt: null,
      cancelAtPeriodEnd: false,
      pendingPlanKey: null,
      provider: "manual",
      hasPaymentMethod: false,
      creditMonths: 0,
      listed: true,
    };
    const { api } = renderAt("/operator/subscriptions", {
      "GET /api/v1/platform/subscriptions": { items: [subscription] },
      [`POST /api/v1/platform/organizations/${studio.organization.id}/billing/payments`]: () =>
        json({ ...subscription, state: "active", planKey: "pro", planName: "מקצועי", priceMinor: 6900 }, 201),
    });

    const card = await screen.findByRole("article", { name: "נשימה מיזוג אוויר" });
    expect(card).toHaveTextContent("בחיפוש");
    await userEvent.click(within(card).getByRole("button", { name: "רישום תשלום" }));
    const dialog = await screen.findByRole("dialog", { name: "רישום תשלום · נשימה מיזוג אוויר" });
    await userEvent.type(within(dialog).getByLabelText(/סיבה/), "Paid by bank transfer");
    await userEvent.click(within(dialog).getByRole("button", { name: "רישום" }));

    await waitFor(() => expect(api.requests.some((r) => r.url.endsWith("/billing/payments"))).toBe(true));
    const sent = api.requests.findIndex((r) => r.url.endsWith("/billing/payments"));
    expect(api.bodies[sent]).toEqual({ amountMinor: 6900, method: "transfer", reason: "Paid by bank transfer" });
  });
});
