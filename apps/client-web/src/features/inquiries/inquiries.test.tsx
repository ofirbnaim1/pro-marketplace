import type { Schemas } from "@promarket/api-client";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, problem, sampleMe, signedInRoutes } from "../../test/api";
import { signedInAuth, signedOutAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";
import { urgencyLabels } from "./inquiries";

const id = "0199e5a1-0000-7000-8000-00000000a001";
const trade = { id: "00000000-0000-7000-8000-00000000c001", slug: "mizug-avir", name: "מיזוג אוויר", licensed: false };
const raanana = { id: "00000000-0000-7000-8000-00000000d001", slug: "raanana", name: "רעננה", area: "sharon" };
const herzliya = { id: "00000000-0000-7000-8000-00000000d004", slug: "herzliya", name: "הרצליה", area: "sharon" };

const business: Schemas["PublicBusiness"] = {
  slug: "mizug-hasharon",
  displayName: "מיזוג השרון",
  about: null,
  yearsInBusiness: null,
  verified: true,
  trades: [trade],
  cities: [raanana, herzliya],
  priceLines: [],
  pictures: [],
  rating: { count: 0, overall: null, quality: null, price: null, time: null, attitude: null },
  responseMinutes: null,
  phone: null,
  emergency: false,
  hours: null,
};

const inquiry: Schemas["Inquiry"] = {
  id,
  status: "contacted",
  urgency: "today",
  preferredTime: null,
  neighbourhood: null,
  trade,
  city: raanana,
  description: "המזגן בסלון מטפטף מים",
  createdAt: "2026-12-24T08:00:00Z",
  firstReplyAt: "2026-12-24T08:10:00Z",
  otherSideReadAt: "2026-12-24T08:09:00Z",
  messages: [
    {
      id: "m1",
      author: "customer",
      body: "המזגן בסלון מטפטף מים",
      photoUrl: null,
      photoThumbnailUrl: null,
      createdAt: "2026-12-24T08:00:00Z",
    },
    {
      id: "m2",
      author: "business",
      body: "אפשר מחר בבוקר",
      photoUrl: null,
      photoThumbnailUrl: null,
      createdAt: "2026-12-24T08:10:00Z",
    },
  ],
  business: { slug: "mizug-hasharon", displayName: "מיזוג השרון" },
  customer: null,
  reviewAvailable: false,
  maxPhotosPerMessage: 5,
};

const list: Schemas["InquiryList"] = {
  items: [
    {
      id,
      status: "contacted",
      urgency: "today",
      trade,
      city: raanana,
      preview: "אפשר מחר בבוקר",
      lastAuthor: "business",
      lastMessageAt: "2026-12-24T08:10:00Z",
      createdAt: "2026-12-24T08:00:00Z",
      unread: 1,
      business: { slug: "mizug-hasharon", displayName: "מיזוג השרון" },
      customerName: null,
    },
  ],
  unreadConversations: 1,
  newCount: 0,
};

let restore: (() => void) | null = null;
afterEach(() => {
  vi.unstubAllGlobals();
  restore?.();
  restore = null;
  sessionStorage.clear();
});

function renderAt(url: string, api: Record<string, unknown>, signedIn = true, width = 360) {
  restore = screenWidth(width);
  const stub = apiStub({ ...signedInRoutes, ...api });
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(
    <div dir="rtl">
      <App
        router={router}
        auth={signedIn ? signedInAuth() : signedOutAuth()}
        apiUrl="https://api.test"
        fetch={stub.fetch}
      />
    </div>,
  );
  return { stub, router };
}

describe("contacting a business (M-5)", () => {
  it("links the business page to its contact form", async () => {
    renderAt("/p/mizug-hasharon", { "GET /api/v1/public/businesses/mizug-hasharon": business }, false);
    expect(await screen.findByRole("link", { name: "שליחת פנייה" })).toHaveAttribute(
      "href",
      "/p/mizug-hasharon/contact",
    );
  });

  it.each([360, 1280])(
    "walks a visitor through one question a step, moving on at a tap, and asks them to sign in only on send, at %i px",
    async (width) => {
      const { router } = renderAt(
        "/p/mizug-hasharon/contact",
        { "GET /api/v1/public/businesses/mizug-hasharon": business },
        false,
        width,
      );
      expect(await screen.findByRole("heading", { level: 1, name: "מיזוג השרון" })).toBeInTheDocument();
      const bar = screen.getByRole("list", { name: "שלבי הפנייה" });
      expect(within(bar).getAllByRole("listitem")).toHaveLength(4);
      expect(within(bar).getByText("מה").closest("li")).toHaveAttribute("aria-current", "step");
      expect(screen.getByRole("heading", { level: 2, name: "מה קרה?" })).toBeInTheDocument();

      // Step 1: the description.
      await userEvent.click(screen.getByRole("button", { name: "המשך" }));
      expect(screen.getByText("תארו את העבודה בכמה מילים (לפחות 10 תווים).")).toBeInTheDocument();
      await userEvent.type(screen.getByLabelText(/מה צריך לעשות/), "המזגן בסלון מטפטף מים");
      await userEvent.click(screen.getByRole("button", { name: "המשך" }));

      // Step 2: the city as large buttons, no "continue" until one is picked; a tap moves on.
      const where = screen.getByRole("heading", { level: 2, name: "איפה?" });
      await waitFor(() => expect(where).toHaveFocus());
      expect(within(bar).getByText("המזגן בסלון מטפטף…")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "המשך" })).toBeNull();
      await userEvent.click(screen.getByRole("button", { name: raanana.name }));

      // Step 3: "when?", the soonest first; a tap moves on to sending.
      await waitFor(() => expect(screen.getByRole("heading", { level: 2, name: "מתי?" })).toHaveFocus());
      expect(within(bar).getByText(raanana.name)).toBeInTheDocument();
      const options = within(screen.getByRole("group", { name: "מתי?" })).getAllByRole("button");
      expect(options[0]).toHaveTextContent("הכי מהר שאפשר");
      await userEvent.click(options[0]!);

      // Step 4: what was written, the answers in the bar with a way back to each, then sign-in and send.
      expect(screen.getByRole("heading", { level: 2, name: "בדיקה ושליחה" })).toBeInTheDocument();
      expect(screen.getByText("המזגן בסלון מטפטף מים")).toBeInTheDocument();
      expect(screen.getByText(`${raanana.name} · ${urgencyLabels.today}`)).toBeInTheDocument();
      await userEvent.click(within(bar).getByRole("button", { name: /^עריכה: מה,/ }));
      expect(screen.getByLabelText(/מה צריך לעשות/)).toHaveValue("המזגן בסלון מטפטף מים");
      // Every other answer is there, so "continue" goes straight back to sending.
      await userEvent.click(screen.getByRole("button", { name: "המשך" }));
      expect(screen.getByRole("heading", { level: 2, name: "בדיקה ושליחה" })).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "התחברות ושליחה" }));
      await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
      expect(router.state.location.search).toContain(encodeURIComponent("/p/mizug-hasharon/contact"));
      const draft = sessionStorage.getItem("promarket.inquiry-draft.mizug-hasharon") ?? "";
      expect(draft).toContain("מטפטף");
      expect(JSON.parse(draft)).toMatchObject({ cityId: raanana.id, urgency: "today" });
    },
  );

  it('asks only "when?" when the draft already holds what and where', async () => {
    sessionStorage.setItem(
      "promarket.inquiry-draft.mizug-hasharon",
      JSON.stringify({ cityId: raanana.id, description: "המזגן בסלון מטפטף מים" }),
    );
    renderAt("/p/mizug-hasharon/contact", { "GET /api/v1/public/businesses/mizug-hasharon": business });
    expect(await screen.findByRole("heading", { level: 2, name: "מתי?" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /השבוע/ }));
    expect(screen.getByRole("heading", { level: 2, name: "בדיקה ושליחה" })).toBeInTheDocument();
  });

  it.each([360, 1280])("sends a signed-in customer's inquiry and opens its chat, at %i px", async (width) => {
    sessionStorage.setItem(
      "promarket.inquiry-draft.mizug-hasharon",
      JSON.stringify({ cityId: raanana.id, description: "המזגן בסלון מטפטף מים", urgency: "today" }),
    );
    const { stub, router } = renderAt(
      "/p/mizug-hasharon/contact",
      {
        "GET /api/v1/public/businesses/mizug-hasharon": business,
        "POST /api/v1/me/inquiries": json(inquiry, 201),
        [`GET /api/v1/me/inquiries/${id}`]: inquiry,
        [`POST /api/v1/me/inquiries/${id}/read`]: new Response(null, { status: 204 }),
        "GET /api/v1/me/inquiries": list,
      },
      true,
      width,
    );
    // A draft with the description and the city opens on the last step.
    expect(await screen.findByRole("heading", { level: 2, name: "בדיקה ושליחה" })).toBeInTheDocument();
    expect(screen.getByText("המזגן בסלון מטפטף מים")).toBeInTheDocument();
    // One line on who sees the details (LEGAL-1).
    expect(screen.getAllByRole("link", { name: "איך זה עובד" }).map((link) => link.getAttribute("href"))).toContain(
      "/how-it-works#phone",
    );
    await userEvent.click(screen.getByRole("button", { name: "שליחת הפנייה" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/me/inquiries/${id}`));
    expect(stub.bodies).toContainEqual(
      expect.objectContaining({
        businessSlug: "mizug-hasharon",
        cityId: raanana.id,
        tradeId: trade.id,
        urgency: "today",
      }),
    );
    expect(sessionStorage.getItem("promarket.inquiry-draft.mizug-hasharon")).toBeNull();
  });

  it("holds a signed-in customer on the terms before the form, keeping the typed draft (LEGAL-1)", async () => {
    sessionStorage.setItem(
      "promarket.inquiry-draft.mizug-hasharon",
      JSON.stringify({ cityId: raanana.id, description: "המזגן בסלון מטפטף מים", urgency: "this_week" }),
    );
    const accepted = {
      version: "v",
      effectiveDate: "2026-12-25",
      contentHash: "a".repeat(64),
      accepted: true,
      acceptedVersion: "v",
      acceptedAt: "2026-12-25T10:00:00Z",
    };
    let state: Record<string, unknown> = { ...accepted, accepted: false, acceptedVersion: null, acceptedAt: null };
    renderAt("/p/mizug-hasharon/contact", {
      "GET /api/v1/public/businesses/mizug-hasharon": business,
      "GET /api/v1/me/terms": () => json(state),
      "POST /api/v1/me/terms/accept": () => json((state = accepted)),
    });
    expect(await screen.findByRole("heading", { level: 1, name: "לפני שממשיכים" })).toBeInTheDocument();
    expect(screen.queryByText("המזגן בסלון מטפטף מים")).toBeNull();
    await userEvent.click(screen.getByRole("checkbox", { name: /קראתי ואני מסכים/ }));
    await userEvent.click(screen.getByRole("button", { name: "המשך" }));
    expect(await screen.findByText("המזגן בסלון מטפטף מים")).toBeInTheDocument();
  });

  it("asks an account without a name for one before sending, and saves it first", async () => {
    sessionStorage.setItem(
      "promarket.inquiry-draft.mizug-hasharon",
      JSON.stringify({ cityId: raanana.id, description: "המזגן בסלון מטפטף מים", urgency: "this_week" }),
    );
    const nameless = { ...sampleMe, displayName: null, email: null, phone: "+972501234567", memberships: [] };
    const { stub, router } = renderAt("/p/mizug-hasharon/contact", {
      "POST /api/v1/session": nameless,
      "PATCH /api/v1/me": { ...nameless, displayName: "יעל" },
      "GET /api/v1/public/businesses/mizug-hasharon": business,
      "POST /api/v1/me/inquiries": json(inquiry, 201),
      [`GET /api/v1/me/inquiries/${id}`]: inquiry,
      [`POST /api/v1/me/inquiries/${id}/read`]: new Response(null, { status: 204 }),
      "GET /api/v1/me/inquiries": list,
    });
    const field = await screen.findByLabelText(/השם שלכם/);
    await userEvent.click(screen.getByRole("button", { name: "שליחת הפנייה" }));
    expect(screen.getByText("כתבו את השם שלכם, כדי שהעסק יידע למי לענות.")).toBeInTheDocument();
    expect(stub.requests.some((request) => request.url.endsWith("/me/inquiries") && request.method === "POST")).toBe(
      false,
    );

    await userEvent.type(field, "יעל");
    await userEvent.click(screen.getByRole("button", { name: "שליחת הפנייה" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/me/inquiries/${id}`));
    const patch = stub.requests.findIndex((request) => request.method === "PATCH");
    const post = stub.requests.findIndex(
      (request) => request.method === "POST" && request.url.endsWith("/me/inquiries"),
    );
    expect(stub.bodies[patch]).toEqual({ displayName: "יעל" });
    expect(patch).toBeLessThan(post);
  });

  it("says when the weekly limit to one business is reached", async () => {
    sessionStorage.setItem(
      "promarket.inquiry-draft.mizug-hasharon",
      JSON.stringify({ cityId: raanana.id, description: "המזגן בסלון מטפטף מים", urgency: "this_week" }),
    );
    renderAt("/p/mizug-hasharon/contact", {
      "GET /api/v1/public/businesses/mizug-hasharon": business,
      "POST /api/v1/me/inquiries": problem(429, "inquiry.business_limit", { "Retry-After": "86400" }),
    });
    await userEvent.click(await screen.findByRole("button", { name: "שליחת הפנייה" }));
    expect(await screen.findByText(/כבר נשלחה פנייה לעסק הזה השבוע/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "הפניות שלי" })).toHaveAttribute("href", "/me/inquiries");
  });
});

describe("My inquiries and the chat (M-5)", () => {
  it.each([360, 1280])("lists the conversations with unread counts and a badge on the tab, at %i px", async (width) => {
    renderAt("/me/inquiries", { "GET /api/v1/me/inquiries": list }, true, width);
    expect(await screen.findByRole("heading", { level: 1, name: "הפניות שלי" })).toBeInTheDocument();
    const rows = await screen.findByRole("list", { name: "הפניות שלי" });
    const row = within(rows).getByRole("link");
    expect(row).toHaveAttribute("href", `/me/inquiries/${id}`);
    expect(row).toHaveTextContent("מיזוג השרון");
    expect(row).toHaveTextContent("בשיחה");
    expect(within(row).getByRole("img", { name: "הודעה חדשה אחת" })).toBeInTheDocument();
    expect(await screen.findByRole("img", { name: "שיחה אחת עם תשובה חדשה" })).toBeInTheDocument();
  });

  it("shows an empty list with a way to find a professional", async () => {
    renderAt("/me/inquiries", { "GET /api/v1/me/inquiries": { items: [], unreadConversations: 0, newCount: 0 } });
    expect(await screen.findByText("עוד לא נשלחו פניות")).toBeInTheDocument();
  });

  it.each([360, 1280])("opens the chat, reads it and sends a message, at %i px", async (width) => {
    const sent = {
      id: "m3",
      author: "customer",
      body: "מעולה, תודה",
      photoUrl: null,
      photoThumbnailUrl: null,
      createdAt: "2026-12-24T09:00:00Z",
    };
    const { stub } = renderAt(
      `/me/inquiries/${id}`,
      {
        [`GET /api/v1/me/inquiries/${id}`]: inquiry,
        [`POST /api/v1/me/inquiries/${id}/read`]: new Response(null, { status: 204 }),
        [`POST /api/v1/me/inquiries/${id}/messages`]: json(sent, 201),
        "GET /api/v1/me/inquiries": list,
      },
      true,
      width,
    );
    const messages = await screen.findByRole("list", { name: "ההודעות בפנייה" });
    expect(within(messages).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "מיזוג השרון" })).toHaveAttribute("href", "/p/mizug-hasharon");
    await waitFor(() => expect(stub.requests.some((r) => r.method === "POST" && r.url.endsWith("/read"))).toBe(true));

    await userEvent.type(screen.getByLabelText("הודעה לעסק"), "מעולה, תודה");
    await userEvent.click(screen.getByRole("button", { name: "שליחה" }));
    expect(await within(messages).findByText("מעולה, תודה")).toBeInTheDocument();
    expect(stub.bodies).toContainEqual({ body: "מעולה, תודה" });
  });

  it.each([360, 1280])(
    "sends photos: each to storage, finalized, then one message with their ids, at %i px",
    async (width) => {
      const mediaId = "0199e5a1-0000-7000-8000-00000000f001";
      const storage = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
      vi.stubGlobal("fetch", storage);
      const withPhoto = {
        ...inquiry,
        messages: [
          ...inquiry.messages,
          {
            id: "m3",
            author: "customer" as const,
            body: "ככה זה נראה",
            photoUrl: "https://media.test/large.webp",
            photoThumbnailUrl: "https://media.test/small.webp",
            createdAt: "2026-12-24T09:00:00Z",
          },
        ],
      };
      let sentYet = false;
      const { stub } = renderAt(
        `/me/inquiries/${id}`,
        {
          [`GET /api/v1/me/inquiries/${id}`]: () => json(sentYet ? withPhoto : inquiry),
          [`POST /api/v1/me/inquiries/${id}/read`]: new Response(null, { status: 204 }),
          [`POST /api/v1/me/inquiries/${id}/photos`]: json(
            {
              mediaId,
              uploadForm: { url: "https://storage.test/media", fields: { key: `incoming/${mediaId}` } },
              maxBytes: 8388608,
              contentType: "image/png",
              expiresAt: "2026-12-24T09:10:00Z",
            },
            201,
          ),
          [`POST /api/v1/me/inquiries/${id}/photos/${mediaId}/finalize`]: {
            mediaId,
            url: null,
            thumbnailUrl: null,
            width: 800,
            height: 600,
          },
          [`POST /api/v1/me/inquiries/${id}/messages`]: () => {
            sentYet = true;
            return json(withPhoto.messages[2], 201);
          },
          "GET /api/v1/me/inquiries": list,
        },
        true,
        width,
      );
      await screen.findByRole("list", { name: "ההודעות בפנייה" });
      const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
      await userEvent.upload(input, new File([new Uint8Array([137, 80, 78, 71])], "leak.png", { type: "image/png" }));
      expect(await screen.findByRole("list", { name: "תמונות שיישלחו" })).toBeInTheDocument();
      await userEvent.type(screen.getByLabelText("הודעה לעסק"), "ככה זה נראה");
      await userEvent.click(screen.getByRole("button", { name: "שליחה עם התמונות" }));

      const photo = await screen.findByRole("button", { name: "פתיחה בגודל מלא: תמונה ששלחת" });
      expect(storage).toHaveBeenCalledTimes(1);
      expect(storage.mock.calls[0]![0]).toBe("https://storage.test/media");
      expect(stub.bodies).toContainEqual({ contentType: "image/png", bytes: 4 });
      expect(stub.bodies).toContainEqual({ body: "ככה זה נראה", mediaIds: [mediaId] });
      await userEvent.click(photo);
      expect(await screen.findByRole("dialog", { name: "תמונה ששלחת" })).toBeInTheDocument();
    },
  );

  it("refuses a file that is not a photo before anything is sent", async () => {
    const { stub } = renderAt(`/me/inquiries/${id}`, {
      [`GET /api/v1/me/inquiries/${id}`]: inquiry,
      [`POST /api/v1/me/inquiries/${id}/read`]: new Response(null, { status: 204 }),
    });
    await screen.findByRole("list", { name: "ההודעות בפנייה" });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    await userEvent.upload(input, new File(["%PDF"], "bill.pdf", { type: "application/pdf" }), { applyAccept: false });
    expect(await screen.findByText("אפשר לצרף תמונות JPEG, PNG או WebP בלבד.")).toBeInTheDocument();
    expect(stub.requests.some((r) => r.url.includes("/photos"))).toBe(false);
  });

  it("shows a closed inquiry without the message box", async () => {
    renderAt(`/me/inquiries/${id}`, {
      [`GET /api/v1/me/inquiries/${id}`]: { ...inquiry, status: "closed" },
      [`POST /api/v1/me/inquiries/${id}/read`]: new Response(null, { status: 204 }),
    });
    expect(await screen.findByText(/הפנייה סגורה/)).toBeInTheDocument();
    expect(screen.queryByLabelText("הודעה לעסק")).not.toBeInTheDocument();
  });

  it("says when the inquiry is not the customer's", async () => {
    renderAt(`/me/inquiries/${id}`, { [`GET /api/v1/me/inquiries/${id}`]: problem(404, "inquiry.not_found") });
    expect(await screen.findByRole("heading", { name: "הפנייה לא נמצאה" })).toBeInTheDocument();
  });
});
