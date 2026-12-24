import { render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { createApi } from "../api/ApiProvider";
import { apiStub } from "../test/api";
import { signedInAuth } from "../test/auth";
import { createStudio, organizationId, testNow } from "../test/studio";
import { App, createQueryClient } from "./App";
import { startFirstReads } from "./firstReads";
import { routes } from "./routes";

/** Starts the reads as `main.tsx` does, with nothing rendered yet. */
function start(pathname: string, search = "") {
  const studio = createStudio();
  const stub = apiStub(studio.routes);
  const auth = signedInAuth();
  const queryClient = createQueryClient();
  const api = createApi({ baseUrl: "https://api.test", auth, fetch: stub.fetch });
  startFirstReads({ queryClient, api, pathname, search, studioSlug: null, now: testNow });
  const renderApp = () =>
    render(
      <App
        router={createMemoryRouter(routes, { initialEntries: [pathname + search] })}
        auth={auth}
        now={testNow}
        queryClient={queryClient}
        api={api}
      />,
    );
  const calls = () => stub.requests.map((request) => `${request.method} ${new URL(request.url).pathname}`);
  return { stub, renderApp, calls };
}

const studioPath = `/api/v1/organizations/${organizationId}`;

describe("first reads (board #537, O1)", () => {
  it("starts the session and then the home's reads before anything renders", async () => {
    const { calls } = start("/");
    await waitFor(() =>
      expect(calls()).toEqual([
        "POST /api/v1/session",
        `GET ${studioPath}/me/profile`,
        `GET ${studioPath}/me/notifications`,
      ]),
    );
  });

  it("the home then reads nothing a second time", async () => {
    const { renderApp, calls } = start("/");
    await waitFor(() => expect(calls()).toHaveLength(3));
    renderApp();
    expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
    await screen.findAllByRole("link", { name: "התראות" });
    for (const call of ["POST /api/v1/session", `GET ${studioPath}/me/profile`, `GET ${studioPath}/me/notifications`])
      expect(calls().filter((made) => made === call)).toHaveLength(1);
  });

  it("starts the inbox's and the profile's reads", async () => {
    const inbox = start("/inbox");
    await waitFor(() => expect(inbox.calls()).toEqual(["POST /api/v1/session", `GET ${studioPath}/me/notifications`]));
    const profile = start("/profile");
    await waitFor(() => expect(profile.calls()).toEqual(["POST /api/v1/session", `GET ${studioPath}/me/profile`]));
  });

  it("leaves screens it doesn't know to the screen, the studio's old ones included", async () => {
    const book = start("/book");
    await waitFor(() => expect(book.calls()).toEqual(["POST /api/v1/session"]));
  });
});
