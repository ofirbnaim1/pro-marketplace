import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { listenForInstall, resetInstallForTests } from "../../app/install";
import { routes } from "../../app/routes";
import { apiStub } from "../../test/api";
import { signedInAuth } from "../../test/auth";
import { createStudio, testNow } from "../../test/studio";

// Board #347, P-3: never on the first visit, so the member app offers itself in the profile only. Android and desktop
// take the browser's own prompt; an iPhone gets the steps. Nothing shows when the app already runs installed.

const iphone =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

function renderAt(url: string) {
  const studio = createStudio();
  render(
    <div dir="rtl">
      <App
        router={createMemoryRouter(routes, { initialEntries: [url] })}
        auth={signedInAuth()}
        apiUrl="https://api.test"
        fetch={apiStub(studio.routes).fetch}
        now={testNow}
      />
    </div>,
  );
}

/** What Chrome fires when the app may be installed; `prompt` opens its dialog. */
function offerInstall(outcome: "accepted" | "dismissed" = "accepted") {
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
    prompt: vi.fn(() => Promise.resolve()),
    userChoice: Promise.resolve({ outcome }),
  });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

function runInstalled() {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: query === "(display-mode: standalone)",
      addEventListener() {},
      removeEventListener() {},
    })),
  );
}

beforeEach(() => listenForInstall(window));
afterEach(() => {
  resetInstallForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("installing the app from the profile (P-3)", () => {
  it("takes the browser's own prompt, keeps Chrome's banner away, and goes once installed", async () => {
    renderAt("/profile");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: /התקנת האפליקציה/ })).not.toBeInTheDocument();

    const event = offerInstall();
    expect(event.defaultPrevented).toBe(true);
    await userEvent.click(await screen.findByRole("button", { name: /התקנת האפליקציה/ }));
    expect(event.prompt).toHaveBeenCalledOnce();

    act(() => {
      window.dispatchEvent(new Event("appinstalled"));
    });
    expect(screen.queryByRole("button", { name: /התקנת האפליקציה/ })).not.toBeInTheDocument();
  });

  it("shows an iPhone the steps: Share, then Add to Home Screen", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(iphone);
    renderAt("/profile");
    await userEvent.click(await screen.findByRole("button", { name: /התקנת האפליקציה/ }));

    const sheet = await screen.findByRole("dialog", { name: "התקנה באייפון" });
    const steps = within(sheet)
      .getAllByRole("listitem")
      .map((step) => step.textContent);
    expect(steps).toEqual([
      expect.stringContaining("שיתוף"),
      expect.stringContaining("הוספה למסך הבית"),
      expect.stringContaining("הוספה"),
    ]);
    await userEvent.click(within(sheet).getByRole("button", { name: "הבנתי" }));
    expect(screen.queryByRole("dialog", { name: "התקנה באייפון" })).not.toBeInTheDocument();
  });

  it("says nothing inside Instagram's browser, even when it fires a prompt (SL-7)", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
      `${iphone.replace(" Safari/604.1", "")} Instagram 390.0.0.27.80`,
    );
    renderAt("/profile");
    await screen.findByRole("heading", { level: 1 });
    offerInstall();
    expect(screen.queryByRole("button", { name: /התקנת האפליקציה/ })).not.toBeInTheDocument();
  });

  it("says nothing when the app already runs installed", async () => {
    runInstalled();
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(iphone);
    renderAt("/profile");
    await screen.findByRole("heading", { level: 1 });
    offerInstall();
    expect(screen.queryByRole("button", { name: /התקנת האפליקציה/ })).not.toBeInTheDocument();
  });
});

describe("the home (P-3)", () => {
  it("offers no install card, even when the browser offers a prompt", async () => {
    offerInstall();
    renderAt("/");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("region", { name: "ProMarket על המסך הראשי" })).not.toBeInTheDocument();
  });
});
