import type { Schemas } from "@promarket/api-client";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, problem, roleSummary, sampleMe } from "../../test/api";
import { signedInAuth } from "../../test/auth";
import { permissionsFor } from "../../test/permissions";
import { screenWidth } from "../../test/screens";
import { chooseOption } from "../../test/select";

const studio = sampleMe.memberships[0]!;
const base = `/api/v1/organizations/${studio.organization.id}`;
const id = "0199e5a1-0000-7000-8000-00000000a001";
const trade = { id: "00000000-0000-7000-8000-00000000c001", slug: "mizug-avir", name: "מיזוג אוויר", licensed: false };
const city = { id: "00000000-0000-7000-8000-00000000d001", slug: "raanana", name: "רעננה", area: "sharon" };

const summary: Schemas["InquirySummary"] = {
  id,
  status: "new",
  urgency: "today",
  trade,
  city,
  preview: "המזגן בסלון מטפטף מים",
  lastAuthor: "customer",
  lastMessageAt: "2026-12-24T08:00:00Z",
  createdAt: "2026-12-24T08:00:00Z",
  unread: 1,
  business: null,
  customerName: "נועה לוי",
};

const inquiry: Schemas["Inquiry"] = {
  id,
  status: "new",
  urgency: "today",
  preferredTime: "בבוקר",
  neighbourhood: "מרכז העיר",
  trade,
  city,
  description: "המזגן בסלון מטפטף מים",
  createdAt: "2026-12-24T08:00:00Z",
  firstReplyAt: null,
  otherSideReadAt: "2026-12-24T08:00:01Z",
  messages: [
    {
      id: "m1",
      author: "customer",
      body: "המזגן בסלון מטפטף מים",
      photoUrl: null,
      photoThumbnailUrl: null,
      createdAt: "2026-12-24T08:00:00Z",
    },
  ],
  business: null,
  customer: { displayName: "נועה לוי", email: "noa@example.com", phone: null },
  reviewAvailable: false,
  maxPhotosPerMessage: 5,
};

let restore: (() => void) | undefined;
afterEach(() => restore?.());

function renderAt(url: string, width: number, extra: Record<string, unknown> = {}, canInquiries = true) {
  restore = screenWidth(width);
  const permissions = [
    ...permissionsFor.owner,
    "marketplace.reviews.reply",
    ...(canInquiries ? ["inquiries.manage"] : []),
  ];
  const me = { ...sampleMe, memberships: [{ ...studio, roles: [roleSummary("owner")], permissions }] };
  const api = apiStub({
    "POST /api/v1/session": me,
    [`GET ${base}`]: { ...studio.organization, timeZone: "Asia/Jerusalem", version: "1" },
    [`GET ${base}/inquiries`]: { items: [summary], unreadConversations: 1, newCount: 1 },
    [`GET ${base}/inquiries/${id}`]: inquiry,
    [`POST ${base}/inquiries/${id}/read`]: new Response(null, { status: 204 }),
    ...extra,
  });
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(<App router={router} auth={signedInAuth()} apiUrl="https://api.test" fetch={api.fetch} />);
  return { api, router };
}

describe("the business's inquiries in the console (M-5)", () => {
  it.each([360, 1280])("lists the inbox with unread counts and a badge on the menu, at %i px", async (width) => {
    renderAt(`/o/${studio.organization.slug}/inquiries`, width);
    expect(await screen.findByRole("heading", { level: 1, name: "פניות מלקוחות" })).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "פניות" });
    const row = within(list).getByRole("link");
    expect(row).toHaveTextContent("נועה לוי");
    expect(row).toHaveTextContent("חדשה");
    expect(within(row).getByRole("img", { name: "הודעה חדשה אחת" })).toBeInTheDocument();
    expect(row).toHaveAttribute("href", `/o/${studio.organization.slug}/inquiries/${id}`);
    await waitFor(() =>
      expect(screen.getAllByRole("img", { name: "פנייה אחת מחכה לתשובה" }).length).toBeGreaterThan(0),
    );
  });

  it("filters to the unread and the new", async () => {
    renderAt(`/o/${studio.organization.slug}/inquiries`, 1280);
    await screen.findByRole("list", { name: "פניות" });
    await userEvent.click(screen.getByRole("button", { name: /^פתוחות/ }));
    expect(screen.getByRole("list", { name: "פניות" })).toBeInTheDocument();
  });

  it("counts the filters and searches the inbox", async () => {
    renderAt(`/o/${studio.organization.slug}/inquiries`, 1280);
    await screen.findByRole("list", { name: "פניות" });
    expect(screen.getByRole("button", { name: "לא נקראו 1" })).toBeInTheDocument();
    await userEvent.type(screen.getByRole("searchbox", { name: "חיפוש בפניות" }), "שרברב");
    expect(await screen.findByText("לא נמצאה פנייה שמתאימה")).toBeInTheDocument();
  });

  it.each([360, 1280])("opens a conversation, reads it, answers and sets the status, at %i px", async (width) => {
    const answered = {
      id: "m2",
      author: "business",
      body: "נגיע מחר ב-9",
      photoUrl: null,
      photoThumbnailUrl: null,
      createdAt: "2026-12-24T09:00:00Z",
    };
    const { api } = renderAt(`/o/${studio.organization.slug}/inquiries/${id}`, width, {
      [`POST ${base}/inquiries/${id}/messages`]: json(answered, 201),
      [`PUT ${base}/inquiries/${id}/status`]: { ...inquiry, status: "quoted" },
    });
    expect(await screen.findByRole("heading", { level: 1, name: "נועה לוי" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "noa@example.com" })).toHaveAttribute("href", "mailto:noa@example.com");
    await waitFor(() => expect(api.requests.some((r) => r.method === "POST" && r.url.endsWith("/read"))).toBe(true));

    await userEvent.type(screen.getByLabelText("תשובה ללקוח"), "נגיע מחר ב-9");
    await userEvent.click(screen.getByRole("button", { name: "שליחה" }));
    expect(await screen.findByText("נגיע מחר ב-9")).toBeInTheDocument();
    expect(api.bodies).toContainEqual({ body: "נגיע מחר ב-9" });

    await chooseOption(userEvent, screen.getByLabelText("מה המצב של הפנייה?"), "quoted");
    await waitFor(() => expect(api.bodies).toContainEqual({ status: "quoted" }));
  });

  it.each([360, 1280])(
    "answers with a photo: storage, finalize, then the message with its id, at %i px",
    async (width) => {
      const mediaId = "0199e5a1-0000-7000-8000-00000000f002";
      const storage = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
      vi.stubGlobal("fetch", storage);
      const { api } = renderAt(`/o/${studio.organization.slug}/inquiries/${id}`, width, {
        [`POST ${base}/inquiries/${id}/photos`]: json(
          {
            mediaId,
            uploadForm: { url: "https://storage.test/media", fields: { key: `incoming/${mediaId}` } },
            maxBytes: 8388608,
            contentType: "image/jpeg",
            expiresAt: "2026-12-24T09:10:00Z",
          },
          201,
        ),
        [`POST ${base}/inquiries/${id}/photos/${mediaId}/finalize`]: {
          mediaId,
          url: null,
          thumbnailUrl: null,
          width: 10,
          height: 10,
        },
        [`POST ${base}/inquiries/${id}/messages`]: json(
          {
            id: "m9",
            author: "business",
            body: null,
            photoUrl: null,
            photoThumbnailUrl: null,
            createdAt: "2026-12-24T09:00:00Z",
          },
          201,
        ),
      });
      expect(await screen.findByRole("heading", { level: 1, name: "נועה לוי" })).toBeInTheDocument();
      const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
      await userEvent.upload(input, new File([new Uint8Array([255, 216, 255])], "quote.jpg", { type: "image/jpeg" }));
      await userEvent.click(screen.getByRole("button", { name: "שליחה עם התמונות" }));
      await waitFor(() => expect(api.bodies).toContainEqual({ body: null, mediaIds: [mediaId] }));
      expect(storage).toHaveBeenCalledTimes(1);
      vi.unstubAllGlobals();
    },
  );

  it("says when a closed inquiry takes no answer", async () => {
    renderAt(`/o/${studio.organization.slug}/inquiries/${id}`, 1280, {
      [`GET ${base}/inquiries/${id}`]: { ...inquiry, status: "closed" },
    });
    expect(await screen.findByText("הפנייה סגורה. כדי לכתוב ללקוח, שנו את הסטטוס.")).toBeInTheDocument();
    expect(screen.queryByLabelText("תשובה ללקוח")).not.toBeInTheDocument();
  });

  it("shows not found for another business's inquiry", async () => {
    renderAt(`/o/${studio.organization.slug}/inquiries/${id}`, 1280, {
      [`GET ${base}/inquiries/${id}`]: problem(404, "inquiry.not_found"),
    });
    expect(await screen.findByRole("heading", { name: "הפנייה לא נמצאה" })).toBeInTheDocument();
  });

  it("hides the inbox from a member without inquiries.manage", async () => {
    const { api } = renderAt(`/o/${studio.organization.slug}/today`, 1280, {}, false);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: /פניות מלקוחות/ })).not.toBeInTheDocument();
    expect(api.requests.some((r) => r.url.endsWith("/inquiries"))).toBe(false);
  });
});

describe("the professional's dashboard and the one waiting-for-reply number", () => {
  const reviews = {
    items: [],
    nextBefore: null,
    rating: { count: 12, overall: 4.8, quality: 4.9, price: 4.6, time: 4.8, attitude: 4.9 },
  };

  it.each([360, 1280])(
    "shows the same count in the badge, the inbox headline and the dashboard, at %i px",
    async (width) => {
      const { router } = renderAt(`/o/${studio.organization.slug}/today`, width, {
        [`GET ${base}/business/reviews`]: reviews,
      });
      const hero = await screen.findByRole("region", { name: "הצעד הבא" });
      expect(within(hero).getByText("פנייה אחת מחכה לתשובה")).toBeInTheDocument();
      expect(within(hero).getByRole("link", { name: "לתיבת הפניות" })).toHaveAttribute(
        "href",
        `/o/${studio.organization.slug}/inquiries`,
      );
      const rating = await screen.findByRole("region", { name: "הדירוג שלכם" });
      expect(within(rating).getByText("12 ביקורות", { exact: false })).toBeInTheDocument();
      expect(screen.getAllByRole("img", { name: "פנייה אחת מחכה לתשובה" }).length).toBeGreaterThan(0);

      await router.navigate(`/o/${studio.organization.slug}/inquiries`);
      expect(await screen.findByText(/פנייה אחת מחכה לתשובה/)).toBeInTheDocument();
    },
  );
});
