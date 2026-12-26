import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { listenForInstall, resetInstallForTests } from "../../app/install";
import { routes } from "../../app/routes";
import { apiStub } from "../../test/api";
import { signedOutAuth } from "../../test/auth";

// docs/61 section 2: the professionals' `/app` is public, so a link sent to a new phone works before signing in.

const iphone =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const android =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const windows =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function renderAs(agent: string) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(agent);
  render(
    <App
      router={createMemoryRouter(routes, { initialEntries: ["/app"] })}
      auth={signedOutAuth()}
      apiUrl="https://api.test"
      fetch={apiStub({}).fetch}
    />,
  );
}

beforeEach(() => listenForInstall(window));
afterEach(() => {
  resetInstallForTests();
  vi.restoreAllMocks();
});

describe("the professionals' download page", () => {
  it("opens without signing in, on the iPhone steps with the console's name", async () => {
    renderAs(iphone);
    expect(await screen.findByRole("heading", { level: 1, name: "ProMarket לעסקים, באפליקציה" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "אייפון" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/האייקון של/)).toHaveTextContent("ProMarket ניהול");
  });

  it("installs on Android with the browser's prompt", async () => {
    renderAs(android);
    await screen.findByRole("heading", { level: 1 });
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt: vi.fn(() => Promise.resolve()),
      userChoice: Promise.resolve({ outcome: "accepted" as const }),
    });
    act(() => {
      window.dispatchEvent(event);
    });
    await userEvent.click(await screen.findByRole("button", { name: "התקנה בחינם" }));
    expect(event.prompt).toHaveBeenCalledOnce();
  });

  it("gives a computer a QR code for the phone, and links the page from the footer", async () => {
    renderAs(windows);
    expect(await screen.findByRole("img", { name: "קוד QR לדף ההורדה של ProMarket ניהול" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "הורדת האפליקציה" })).toHaveAttribute("href", "/app");
  });
});
