import { render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, problem, sampleMe } from "../../test/api";
import { signedInAuth } from "../../test/auth";
import { createStudio, testNow } from "../../test/studio";

const studio = sampleMe.memberships[0]!;
const profilePath = `GET /api/v1/organizations/${studio.organization.id}/me/profile`;

function renderAt(url: string, routesForApi: Record<string, unknown> = {}) {
  const api = apiStub({ ...createStudio().routes, ...routesForApi });
  render(
    <App
      router={createMemoryRouter(routes, { initialEntries: [url] })}
      auth={signedInAuth()}
      apiUrl="https://api.test"
      fetch={api.fetch}

      now={testNow}
    />,
  );
  return api;
}

const withState = (subscriptionState: string | undefined) => ({
  "POST /api/v1/session": { ...sampleMe, memberships: [{ ...studio, subscriptionState }] },
});

describe("studio states", () => {
  it("says so while the business's subscription is restricted", async () => {
    renderAt("/", withState("restricted"));
    expect(await screen.findByText(/הפעילות של העסק מושהית כרגע/)).toBeInTheDocument();
  });

  it.each([undefined, "active"])("says nothing when the subscription state is %s", async (state) => {
    renderAt("/", withState(state));
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByText(/מושהית/)).not.toBeInTheDocument();
  });

  it("tells an owner or admin without MFA where to turn it on", async () => {
    renderAt("/me", { [profilePath]: problem(403, "auth.mfa_required") });
    // The frame says it once under the heading (the consent section shows its own error too).
    await waitFor(
      () => {
        const notices = screen.getAllByRole("status").filter((node) => node.classList.contains("tp-banner--warning"));
        expect(notices.map((node) => node.textContent)).toEqual([
          expect.stringMatching(/באפליקציית ניהול העסק, במסך אבטחת החשבון/),
        ]);
      },
      { timeout: 3000 },
    );
  });
});
