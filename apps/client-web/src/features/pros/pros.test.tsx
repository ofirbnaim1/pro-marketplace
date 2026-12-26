import { render, screen, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub } from "../../test/api";
import { signedOutAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";
import { consoleSignUpUrl } from "./ProsPage";

const reference = {
  "GET /api/v1/public/trades": {
    items: [{ id: "00000000-0000-7000-8000-00000000c001", slug: "chashmal", name: "חשמל", licensed: true }],
  },
  "GET /api/v1/public/cities": {
    items: [{ id: "00000000-0000-7000-8000-00000000d001", slug: "raanana", name: "רעננה", area: "sharon" }],
  },
};

function renderAt(url: string) {
  const stub = apiStub(reference);
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(
    <div dir="rtl">
      <App router={router} auth={signedOutAuth()} apiUrl="https://api.test" fetch={stub.fetch} />
    </div>,
  );
  return { router };
}

let restoreWidth: (() => void) | null = null;
afterEach(() => {
  restoreWidth?.();
  restoreWidth = null;
  vi.unstubAllEnvs();
});

describe("the professionals' page /pros (MKT-1)", () => {
  it.each([360, 1280])("shows the promise, the steps, the plans and the area, at %i px", async (width) => {
    restoreWidth = screenWidth(width);
    vi.stubEnv("VITE_CONSOLE_URL", "https://console.test/");
    renderAt("/pros");

    expect(
      await screen.findByRole("heading", { level: 1, name: "לקוחות מהאזור מוצאים אתכם. בלי עמלות." }),
    ).toBeInTheDocument();
    expect(document.title).toBe("ProMarket לבעלי מקצוע: לקוחות מהאזור, בלי עמלות");
    for (const name of ["בלי עמלות", "ביקורות אמיתיות בלבד", "פניות ישירות אליכם", "איך זה עובד", "מחיר"]) {
      expect(screen.getByRole("heading", { name })).toBeInTheDocument();
    }
    expect(screen.getByText(/^49\s₪ לחודש$/)).toBeInTheDocument();
    expect(screen.getByText(/^69\s₪ לחודש$/)).toBeInTheDocument();
    expect(await screen.findByText("תחומים: חשמל")).toBeInTheDocument();
    expect(screen.getByText("ערים: רעננה")).toBeInTheDocument();

    const signUps = screen.getAllByRole("link", { name: "מתחילים 30 יום בחינם" });
    expect(signUps).toHaveLength(2);
    for (const link of signUps) expect(link).toHaveAttribute("href", "https://console.test/");
  });

  it("shows no sign-up button when the build has no console address", async () => {
    vi.stubEnv("VITE_CONSOLE_URL", "");
    renderAt("/pros");
    expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "מתחילים 30 יום בחינם" })).not.toBeInTheDocument();
  });

  it("is linked from a visitor's top bar on the directory", async () => {
    renderAt("/pros");
    const bar = await screen.findByRole("navigation", { name: "קישורים" });
    expect(within(bar).getByRole("link", { name: "לבעלי מקצוע" })).toHaveAttribute("href", "/pros");
  });

  it("accepts only an http(s) console origin", () => {
    expect(consoleSignUpUrl({ VITE_CONSOLE_URL: "https://console.test//" } as ImportMetaEnv)).toBe(
      "https://console.test/",
    );
    expect(consoleSignUpUrl({ VITE_CONSOLE_URL: "javascript:alert(1)" } as ImportMetaEnv)).toBeNull();
    expect(consoleSignUpUrl({} as ImportMetaEnv)).toBeNull();
  });
});
