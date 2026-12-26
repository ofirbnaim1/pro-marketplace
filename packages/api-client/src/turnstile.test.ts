import { afterEach, describe, expect, it, vi } from "vitest";
import { getTurnstileToken, TurnstileError, type TurnstileApi } from "./turnstile";

// The api-client tests run in Node: a minimal document stands in for the page.
function fakeDocument() {
  const appended: Array<{ remove: () => void; removed: boolean }> = [];
  const doc = {
    createElement: () => {
      const element = {
        style: { cssText: "" },
        dataset: {},
        removed: false,
        remove: () => void (element.removed = true),
      };
      return element;
    },
    body: { appendChild: (element: (typeof appended)[number]) => void appended.push(element) },
  };
  vi.stubGlobal("document", doc);
  return appended;
}

function widget(onRender: (options: Record<string, unknown>) => void): TurnstileApi & { removed: string[] } {
  const removed: string[] = [];
  return {
    removed,
    render: (_container, options) => {
      onRender(options);
      return "widget-1";
    },
    remove: (id) => void removed.push(id),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("getTurnstileToken", () => {
  it("answers an empty token for local development without a site key", async () => {
    await expect(getTurnstileToken({ local: true })).resolves.toBe("");
  });

  it("fails without a site key outside local development", async () => {
    await expect(getTurnstileToken({ siteKey: " " })).rejects.toMatchObject({ code: "unconfigured" });
  });

  it("renders an interaction-only widget, answers its token and cleans up", async () => {
    const appended = fakeDocument();
    let options: Record<string, unknown> = {};
    const api = widget((o) => {
      options = o;
      queueMicrotask(() => (o.callback as (token: string) => void)("token-1"));
    });

    await expect(getTurnstileToken({ siteKey: "site-key", api })).resolves.toBe("token-1");
    expect(options).toMatchObject({ sitekey: "site-key", appearance: "interaction-only" });
    expect(api.removed).toEqual(["widget-1"]);
    expect(appended[0]?.removed).toBe(true);
  });

  it("rejects when Cloudflare reports an error or the wait runs out", async () => {
    fakeDocument();
    const failing = widget((o) => queueMicrotask(() => (o["error-callback"] as () => void)()));
    await expect(getTurnstileToken({ siteKey: "k", api: failing })).rejects.toEqual(new TurnstileError("failed"));

    const silent = widget(() => undefined);
    await expect(getTurnstileToken({ siteKey: "k", api: silent, timeoutMs: 5 })).rejects.toMatchObject({
      code: "timeout",
    });
  });
});
