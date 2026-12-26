import type { Schemas } from "@promarket/api-client";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, problem, signedInRoutes } from "../../test/api";
import { signedInAuth, signedOutAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";

const trade = { id: "00000000-0000-7000-8000-00000000c001", slug: "mizug-avir", name: "מיזוג אוויר", licensed: false };
const raanana = { id: "00000000-0000-7000-8000-00000000d001", slug: "raanana", name: "רעננה", area: "sharon" };

const business: Schemas["PublicBusiness"] = {
  slug: "mizug-hasharon",
  displayName: "מיזוג השרון",
  about: null,
  yearsInBusiness: null,
  verified: true,
  trades: [trade],
  cities: [raanana],
  priceLines: [],
  pictures: [],
  rating: { count: 0, overall: null, quality: null, price: null, time: null, attitude: null },
  responseMinutes: null,
  phone: null,
  emergency: false,
  hours: null,
};

function entry(slug: string, displayName: string): Schemas["DirectoryEntry"] {
  return {
    slug,
    displayName,
    summary: null,
    coverUrl: null,
    ratingAverage: null,
    ratingCount: 0,
    yearsInBusiness: null,
    verified: true,
    priceFromIls: null,
    responseMinutes: null,
    trades: [trade],
    cities: [raanana],
    emergency: false,
    openNow: null,
  };
}

const businessPath = "/api/v1/public/businesses/mizug-hasharon";
const reviews = { rating: business.rating, items: [], nextBefore: null };
const noContent = () => new Response(null, { status: 204 });

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
  sessionStorage.clear();
});

function renderAt(url: string, api: Record<string, unknown>, signedIn: boolean, width = 360) {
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

const page = { [`GET ${businessPath}`]: business, [`GET ${businessPath}/reviews`]: reviews };

describe("saving a business (task FAV-1)", () => {
  it("sends a visitor to sign in, and remembers what they wanted to save", async () => {
    const { router, stub } = renderAt("/p/mizug-hasharon", page, false);
    await userEvent.click(await screen.findByRole("button", { name: /שמירה/ }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(router.state.location.search).toContain(encodeURIComponent("/p/mizug-hasharon"));
    expect(sessionStorage.getItem("promarket.pending-favorite")).toBe("mizug-hasharon");
    // A visitor's page reads nothing of the account.
    expect(stub.requests.some((r) => new URL(r.url).pathname.includes("/me/"))).toBe(false);
  });

  it("completes the save right after sign-in, and says so", async () => {
    sessionStorage.setItem("promarket.pending-favorite", "mizug-hasharon");
    const { stub } = renderAt(
      "/p/mizug-hasharon",
      {
        ...page,
        "GET /api/v1/me/favorites/slugs": { items: [] },
        "PUT /api/v1/me/favorites/mizug-hasharon": noContent,
      },
      true,
    );

    expect(await screen.findByText("העסק נשמר ברשימה שלך")).toBeInTheDocument();
    expect(stub.requests.some((r) => r.method === "PUT" && new URL(r.url).pathname.endsWith("/mizug-hasharon"))).toBe(
      true,
    );
    expect(sessionStorage.getItem("promarket.pending-favorite")).toBeNull();
  });

  it.each([360, 1280])("saves and removes with the heart on the business page, at %i px", async (width) => {
    let saved = false;
    const { stub } = renderAt(
      "/p/mizug-hasharon",
      {
        ...page,
        "GET /api/v1/me/favorites/slugs": () => json({ items: saved ? ["mizug-hasharon"] : [] }),
        "PUT /api/v1/me/favorites/mizug-hasharon": () => {
          saved = true;
          return noContent();
        },
        "DELETE /api/v1/me/favorites/mizug-hasharon": () => {
          saved = false;
          return noContent();
        },
      },
      true,
      width,
    );

    const heart = await screen.findByRole("button", { name: /שמירה/ });
    expect(heart).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(heart);
    expect(await screen.findByRole("button", { name: /נשמר/ })).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(screen.getByRole("button", { name: /נשמר/ }));
    expect(await screen.findByRole("button", { name: /שמירה/ })).toHaveAttribute("aria-pressed", "false");
    expect(stub.requests.filter((r) => r.method === "PUT" || r.method === "DELETE").map((r) => r.method)).toEqual([
      "PUT",
      "DELETE",
    ]);
  });

  it("puts the heart back when the API refuses", async () => {
    renderAt(
      "/p/mizug-hasharon",
      {
        ...page,
        "GET /api/v1/me/favorites/slugs": { items: [] },
        "PUT /api/v1/me/favorites/mizug-hasharon": problem(404, "business.not_found"),
      },
      true,
    );
    await userEvent.click(await screen.findByRole("button", { name: /שמירה/ }));
    expect(await screen.findByText("לא הצלחנו לעדכן את הרשימה. נסו שוב.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /שמירה/ })).toHaveAttribute("aria-pressed", "false");
  });
});

describe("the saved list /me/favorites (task FAV-1)", () => {
  it.each([360, 1280])("lists the saved businesses as cards with a heart each, at %i px", async (width) => {
    renderAt(
      "/me/favorites",
      {
        "GET /api/v1/me/favorites": { items: [entry("mizug-alon", "מיזוג אלון"), entry("kor-barak", "קור ברק")] },
        "GET /api/v1/me/favorites/slugs": { items: ["mizug-alon", "kor-barak"] },
        "GET /api/v1/me/inquiries": { items: [], unreadConversations: 0, newCount: 0 },
      },
      true,
      width,
    );

    expect(await screen.findByRole("heading", { level: 1, name: "העסקים ששמרתי" })).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "עסקים שמורים" });
    expect(
      within(list)
        .getAllByRole("heading", { level: 2 })
        .map((h) => h.textContent),
    ).toEqual(["מיזוג אלוןמאומת", "קור ברקמאומת"]);
    expect(within(list).getByRole("link", { name: "מיזוג אלון" })).toHaveAttribute("href", "/p/mizug-alon");
    expect(await within(list).findAllByRole("button", { name: /הסרת .* מהרשימה שלי/ })).toHaveLength(2);
  });

  it("says so when nothing is saved yet", async () => {
    renderAt(
      "/me/favorites",
      {
        "GET /api/v1/me/favorites": { items: [] },
        "GET /api/v1/me/favorites/slugs": { items: [] },
        "GET /api/v1/me/inquiries": { items: [], unreadConversations: 0, newCount: 0 },
      },
      true,
    );
    expect(await screen.findByText("עוד לא שמרתם עסקים")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "לחיפוש בעל מקצוע" })).toHaveAttribute("href", "/");
  });

  it("is reached from the account page", async () => {
    renderAt(
      "/me",
      {
        "GET /api/v1/me/inquiries": { items: [], unreadConversations: 0, newCount: 0 },
      },
      true,
    );
    expect(await screen.findByRole("link", { name: "העסקים ששמרתי" })).toHaveAttribute("href", "/me/favorites");
  });
});
