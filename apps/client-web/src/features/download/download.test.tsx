import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { listenForInstall, resetInstallForTests } from "../../app/install";
import { routes } from "../../app/routes";
import { apiStub } from "../../test/api";
import { signedOutAuth } from "../../test/auth";
import { currentDevice, iosBrowser } from "./device";

// docs/61 section 2: one link, `/app`, for every phone and computer. It opens on the steps for the device it is on and
// can switch to another; Android and computers take the browser's prompt, an iPhone the Home Screen steps.

const agents = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  android:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  androidInstagram:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Instagram 309.0.0.40.113 Android",
  windows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};

function useAgent(agent: string) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(agent);
}

function renderApp() {
  const router = createMemoryRouter(routes, { initialEntries: ["/app"] });
  render(
    <div dir="rtl">
      <App router={router} auth={signedOutAuth()} apiUrl="https://api.test" fetch={apiStub({}).fetch} />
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

beforeEach(() => listenForInstall(window));
afterEach(() => {
  resetInstallForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("which device the page starts on", () => {
  it("tells an iPhone, an Android phone and a computer apart", () => {
    useAgent(agents.iphoneSafari);
    expect(currentDevice()).toBe("ios");
    vi.restoreAllMocks();
    useAgent(agents.android);
    expect(currentDevice()).toBe("android");
    vi.restoreAllMocks();
    useAgent(agents.windows);
    expect(currentDevice()).toBe("desktop");
  });

  it("knows Chrome on an iPhone, whose share button is at the top", () => {
    expect(iosBrowser(agents.iphoneChrome)).toBe("chrome");
    expect(iosBrowser(agents.iphoneSafari)).toBe("safari");
    expect(iosBrowser("Mozilla/5.0 (iPhone) FxiOS/132.0")).toBe("other");
  });
});

describe("the download page", () => {
  it("shows an iPhone the Home Screen steps, with the share button at the bottom in Safari", async () => {
    useAgent(agents.iphoneSafari);
    renderApp();
    expect(await screen.findByRole("heading", { level: 1, name: "ProMarket באפליקציה" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "אייפון" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("נגעו בכפתור השיתוף בתחתית המסך.")).toBeInTheDocument();
    expect(screen.getByText("גללו מטה ובחרו ״הוספה למסך הבית״.")).toBeInTheDocument();
    expect(screen.getByText(/iOS 16.4/)).toBeInTheDocument();
  });

  it("points Chrome on an iPhone to the share button beside the address bar", async () => {
    useAgent(agents.iphoneChrome);
    renderApp();
    expect(await screen.findByText("נגעו בכפתור השיתוף בראש המסך, ליד שורת הכתובת.")).toBeInTheDocument();
  });

  it("installs on Android with the browser's own prompt, and says the icon is on its way", async () => {
    useAgent(agents.android);
    renderApp();
    await screen.findByRole("heading", { level: 1 });
    const event = offerInstall("accepted");
    await userEvent.click(await screen.findByRole("button", { name: "התקנה בחינם" }));
    expect(event.prompt).toHaveBeenCalledOnce();
    expect(await screen.findByText("ההתקנה התחילה.")).toBeInTheDocument();
  });

  it("gives Android the menu steps when the browser has not offered its prompt", async () => {
    useAgent(agents.android);
    renderApp();
    expect(await screen.findByText("בחרו ״התקנת אפליקציה״ או ״הוספה למסך הבית״.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "התקנה בחינם" })).not.toBeInTheDocument();
  });

  it("sends Instagram's browser out to Chrome first", async () => {
    useAgent(agents.androidInstagram);
    renderApp();
    expect(await screen.findByText("קודם פותחים בדפדפן")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "פתיחה ב-Chrome" }).getAttribute("href")).toMatch(/^intent:\/\//);
  });

  it("shows a computer a QR code for the phone, and the iPhone steps on request", async () => {
    useAgent(agents.windows);
    renderApp();
    expect(await screen.findByRole("img", { name: "קוד QR לדף ההורדה של ProMarket" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "אייפון" }));
    expect(screen.getByText("נגעו בכפתור השיתוף בתחתית המסך.")).toBeInTheDocument();
  });

  it("says so when it already runs installed, and links the footer only in a browser", async () => {
    useAgent(agents.android);
    renderApp();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByRole("link", { name: "הורדת האפליקציה" })).toHaveAttribute("href", "/app");
  });
});

describe("the installed app", () => {
  it("opens the app instead of the steps, and leaves the download link out of the footer", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query === "(display-mode: standalone)",
        addEventListener() {},
        removeEventListener() {},
      })),
    );
    useAgent(agents.android);
    renderApp();
    expect(await screen.findByRole("heading", { name: "האפליקציה כבר מותקנת" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "הורדת האפליקציה" })).not.toBeInTheDocument();
  });
});
