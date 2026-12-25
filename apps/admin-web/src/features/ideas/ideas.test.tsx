import type { Schemas } from "@promarket/api-client";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, sampleMe } from "../../test/api";
import { signedInAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";

const idea: Schemas["FeatureIdea"] = {
  id: "0199e5a1-0000-7000-8000-000000000f01",
  app: "console",
  kind: "new",
  title: "תזכורת על פנייה שלא נענתה",
  details: "אחרי שעה בלי תשובה",
  status: "new",
  response: null,
  createdAt: "2026-12-20T09:00:00Z",
  updatedAt: "2026-12-20T09:00:00Z",
};

const counts: Schemas["FeatureIdeaCounts"] = { new: 1, reviewing: 0, planned: 0, done: 0, declined: 0 };

let restore: (() => void) | undefined;
afterEach(() => restore?.());

function renderAt(url: string, routesForApi: Record<string, unknown>, width = 1280) {
  restore = screenWidth(width);
  const api = apiStub({ "POST /api/v1/session": sampleMe, ...routesForApi });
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

describe("feature ideas in the console", () => {
  it.each([360, 1280])(
    "sends an idea from the console and lists it, at %i px",
    async (width) => {
      let items: Schemas["FeatureIdea"][] = [];
      const api = renderAt(
        "/o/neshima/ideas",
        {
          "GET /api/v1/me/feature-ideas": () => json({ items }),
          "POST /api/v1/me/feature-ideas": () => {
            items = [idea];
            return json(idea, 201);
          },
        },
        width,
      );
      expect(await screen.findByRole("heading", { level: 1, name: "רעיונות לשיפור" })).toBeInTheDocument();
      await userEvent.type(await screen.findByRole("textbox", { name: /הרעיון בכמה מילים/ }), idea.title);
      await userEvent.click(screen.getByRole("button", { name: "שליחת הרעיון" }));
      await waitFor(() =>
        expect(api.requests.some((r) => r.url.endsWith("/me/feature-ideas") && r.method === "POST")).toBe(true),
      );
      const sent = api.requests.findIndex((r) => r.url.endsWith("/me/feature-ideas") && r.method === "POST");
      expect(api.bodies[sent]).toEqual({ app: "console", kind: "new", title: idea.title, details: null });
      expect(await screen.findByRole("article", { name: idea.title })).toBeInTheDocument();
    },
    20_000,
  );
});

describe("the operator's ideas", () => {
  it.each([360, 1280])(
    "lists new ideas with the author, and answers one, at %i px",
    async (width) => {
      const api = renderAt(
        "/operator/ideas",
        {
          "GET /api/v1/platform/feature-ideas": {
            items: [{ idea, authorName: "אבי לוי", authorContact: "avi@example.com" }],
            counts,
          },
          [`POST /api/v1/platform/feature-ideas/${idea.id}`]: {
            idea: { ...idea, status: "planned", response: "נכנס לתכנון" },
            authorName: "אבי לוי",
            authorContact: "avi@example.com",
          },
        },
        width,
      );
      const card = await screen.findByRole("article", { name: idea.title });
      expect(within(card).getByText("אבי לוי")).toBeInTheDocument();
      expect(within(card).getByText("avi@example.com")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "התקבל (1)" })).toHaveAttribute("aria-pressed", "true");
      expect(new URL(api.requests.find((r) => r.url.includes("/platform/feature-ideas"))!.url).search).toBe(
        "?status=new",
      );

      const save = within(card).getByRole("button", { name: "שמירה" });
      expect(save).toBeDisabled();
      await userEvent.selectOptions(within(card).getByRole("combobox", { name: "סטטוס" }), "planned");
      await userEvent.type(within(card).getByRole("textbox", { name: /תשובה לכותב/ }), "  נכנס לתכנון ");
      await userEvent.click(save);
      await waitFor(() => expect(api.requests.some((r) => r.method === "POST" && r.url.endsWith(idea.id))).toBe(true));
      const sent = api.requests.findIndex((r) => r.method === "POST" && r.url.endsWith(idea.id));
      expect(api.bodies[sent]).toEqual({ status: "planned", response: "נכנס לתכנון" });
    },
    20_000,
  );
});
