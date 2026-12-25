import type { Schemas } from "@promarket/api-client";
import { render, screen } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub } from "../../test/api";
import { signedInAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";

const empty = (key: Schemas["OperatorQueueEntry"]["key"]): Schemas["OperatorQueueEntry"] => ({
  key,
  count: 0,
  oldestAt: null,
});

let restore: (() => void) | undefined;
afterEach(() => restore?.());

function renderQueue(queue: Schemas["OperatorQueue"], width = 1280) {
  restore = screenWidth(width);
  const api = apiStub({ "GET /api/v1/platform/queue": queue });
  render(
    <App
      router={createMemoryRouter(routes, { initialEntries: ["/operator"] })}
      auth={signedInAuth()}
      apiUrl="https://api.test"
      fetch={api.fetch}
    />,
  );
  return api;
}

describe("the operator's queue (OPS-2)", () => {
  it.each([360, 1280])(
    "is the landing tab and lists only what waits, each row linking to its screen, at %i px",
    async (width) => {
      const old = new Date(Date.now() - 4 * 86_400_000).toISOString();
      renderQueue(
        {
          items: [
            { key: "verifications", count: 2, oldestAt: old },
            { key: "reviews", count: 1, oldestAt: new Date().toISOString() },
            empty("ideas"),
            empty("subscriptions"),
            empty("webhooks"),
            empty("unlisted"),
          ],
          total: 3,
        },
        width,
      );
      expect(await screen.findByRole("heading", { level: 1, name: "ממתין לטיפול" })).toBeInTheDocument();
      const verifications = await screen.findByRole("link", { name: "אימות עסקים: 2" });
      expect(verifications).toHaveAttribute("href", "/operator/verifications");
      expect(verifications).toHaveTextContent("הכי ותיק: לפני 4 ימים");
      expect(screen.getByRole("link", { name: "ביקורות לטיפול: 1" })).toHaveAttribute("href", "/operator/reviews");
      expect(screen.queryByRole("link", { name: /רעיונות חדשים/ })).not.toBeInTheDocument();
      expect(screen.queryByText("הכל טופל")).not.toBeInTheDocument();
    },
    20_000,
  );

  it("says everything is handled when nothing waits", async () => {
    renderQueue({
      items: ["verifications", "reviews", "ideas", "subscriptions", "webhooks", "unlisted"].map((key) =>
        empty(key as Schemas["OperatorQueueEntry"]["key"]),
      ),
      total: 0,
    });
    expect(await screen.findByText("הכל טופל")).toBeInTheDocument();
  });
});
