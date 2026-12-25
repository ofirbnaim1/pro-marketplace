import type { Schemas } from "@promarket/api-client";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, problem, sampleMe } from "../../test/api";
import { signedInAuth } from "../../test/auth";

const answered: Schemas["FeatureIdea"] = {
  id: "0199e5a1-0000-7000-8000-000000000f01",
  app: "client",
  kind: "improvement",
  title: "לשמור חיפושים אחרונים",
  details: null,
  status: "planned",
  response: "רעיון מצוין, נכנס לתכנון.",
  createdAt: "2026-12-20T09:00:00Z",
  updatedAt: "2026-12-21T09:00:00Z",
};

function renderAt(path: string, routesForApi: Record<string, unknown>) {
  const api = apiStub({ "POST /api/v1/session": { ...sampleMe, memberships: [] }, ...routesForApi });
  render(
    <App
      router={createMemoryRouter(routes, { initialEntries: [path] })}
      auth={signedInAuth()}
      apiUrl="https://api.test"
      fetch={api.fetch}
    />,
  );
  return api;
}

describe("feature ideas", () => {
  it("opens from the profile and shows the ideas sent, with the status and the team's answer", async () => {
    renderAt("/me", { "GET /api/v1/me/feature-ideas": { items: [answered] } });
    await userEvent.click(await screen.findByRole("link", { name: /רעיונות לשיפור/ }));
    expect(await screen.findByRole("heading", { level: 1, name: "רעיונות לשיפור" })).toBeInTheDocument();
    const card = await screen.findByRole("article", { name: "לשמור חיפושים אחרונים" });
    expect(within(card).getByText("בתכנון")).toBeInTheDocument();
    expect(within(card).getByText("תשובת הצוות")).toBeInTheDocument();
    expect(within(card).getByText("רעיון מצוין, נכנס לתכנון.")).toBeInTheDocument();
  });

  it("asks for a title, then sends the idea from the customer app and lists it", async () => {
    let items: Schemas["FeatureIdea"][] = [];
    const api = renderAt("/me/ideas", {
      "GET /api/v1/me/feature-ideas": () => json({ items }),
      "POST /api/v1/me/feature-ideas": async (request: Request) => {
        const body = (await request.json()) as { kind: "new" | "improvement"; title: string; details: string | null };
        const idea = { ...answered, ...body, app: "client" as const, status: "new" as const, response: null };
        items = [idea];
        return json(idea, 201);
      },
    });
    expect(await screen.findByText(/עוד לא שלחת רעיונות/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "שליחת הרעיון" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("כתבו את הרעיון בכמה מילים.");
    expect(api.requests.some((r) => r.method === "POST" && r.url.endsWith("/feature-ideas"))).toBe(false);

    await userEvent.click(screen.getByRole("button", { name: "שיפור למשהו קיים" }));
    await userEvent.type(screen.getByRole("textbox", { name: /הרעיון בכמה מילים/ }), "  תזכורת לפני שהטכנאי מגיע ");
    await userEvent.type(screen.getByRole("textbox", { name: /פרטים/ }), "הודעה שעה לפני");
    await userEvent.click(screen.getByRole("button", { name: "שליחת הרעיון" }));

    await waitFor(() =>
      expect(api.requests.some((r) => r.method === "POST" && r.url.endsWith("/feature-ideas"))).toBe(true),
    );
    const sent = api.requests.findIndex((r) => r.method === "POST" && r.url.endsWith("/feature-ideas"));
    expect(api.bodies[sent]).toEqual({
      app: "client",
      kind: "improvement",
      title: "תזכורת לפני שהטכנאי מגיע",
      details: "הודעה שעה לפני",
    });
    const card = await screen.findByRole("article", { name: "תזכורת לפני שהטכנאי מגיע" });
    expect(within(card).getByText("התקבל")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /הרעיון בכמה מילים/ })).toHaveValue("");
  });

  it("explains a refusal in Hebrew", async () => {
    renderAt("/me/ideas", {
      "GET /api/v1/me/feature-ideas": { items: [] },
      "POST /api/v1/me/feature-ideas": problem(429, "rate_limited", { "Retry-After": "600" }),
    });
    await userEvent.type(await screen.findByRole("textbox", { name: /הרעיון בכמה מילים/ }), "רעיון נוסף");
    await userEvent.click(screen.getByRole("button", { name: "שליחת הרעיון" }));
    expect(await screen.findByText("יותר מדי ניסיונות. נסו שוב בעוד 10 דקות.")).toBeInTheDocument();
  });
});
