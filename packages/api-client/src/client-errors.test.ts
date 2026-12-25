import { describe, expect, it, vi } from "vitest";
import { installClientErrorReporter, messageOf, withoutQuery } from "./client-errors";

function fakeWindow(path = "/p/demo?t=secret", onLine = true) {
  const listeners = new Map<string, (event: Event) => void>();
  return {
    listeners,
    target: {
      addEventListener: (type: string, fn: (event: Event) => void) => listeners.set(type, fn),
      location: { pathname: path } as Location,
      navigator: { onLine },
    } as unknown as Window,
  };
}

const errorEvent = (message: string, extra: Partial<ErrorEvent> = {}) =>
  ({
    message,
    error: new TypeError(message),
    filename: "https://app.test/a.js?v=1",
    lineno: 3,
    colno: 7,
    ...extra,
  }) as unknown as Event;

describe("client error reporter (PERF-1)", () => {
  it("posts an uncaught error without query strings", () => {
    const { listeners, target } = fakeWindow();
    const send = vi.fn();
    installClientErrorReporter({ apiUrl: "https://api.test/", app: "client-web", release: "r1", target, send });
    listeners.get("error")!(errorEvent("x is undefined"));
    expect(send).toHaveBeenCalledTimes(1);
    const [url, body] = send.mock.calls[0]!;
    expect(url).toBe("https://api.test/api/v1/public/client-errors");
    expect(JSON.parse(body)).toEqual({
      app: "client-web",
      kind: "error",
      message: "TypeError: x is undefined",
      source: "https://app.test/a.js",
      line: 3,
      column: 7,
      path: "/p/demo",
      release: "r1",
    });
  });

  it("sends each distinct error once and at most five a page load", () => {
    const { listeners, target } = fakeWindow();
    const send = vi.fn();
    installClientErrorReporter({ apiUrl: "", app: "admin-web", target, send });
    listeners.get("error")!(errorEvent("same"));
    listeners.get("error")!(errorEvent("same"));
    for (let i = 0; i < 10; i++)
      listeners.get("unhandledrejection")!({ reason: new Error(`n${i}`) } as unknown as Event);
    expect(send).toHaveBeenCalledTimes(5);
    expect(send.mock.calls[0]![0]).toBe("/api/v1/public/client-errors");
  });

  it("ignores resource load failures, sends nothing offline or after stop", () => {
    const offline = fakeWindow("/", false);
    const send = vi.fn();
    installClientErrorReporter({ apiUrl: "", app: "client-web", target: offline.target, send });
    offline.listeners.get("error")!(errorEvent("boom"));
    expect(send).not.toHaveBeenCalled();

    const online = fakeWindow("/");
    const stop = installClientErrorReporter({ apiUrl: "", app: "client-web", target: online.target, send });
    online.listeners.get("error")!({ message: undefined, error: undefined } as unknown as Event);
    expect(send).not.toHaveBeenCalled();
    stop();
    online.listeners.get("error")!(errorEvent("late"));
    expect(send).not.toHaveBeenCalled();
  });

  it("keeps only an error's name and message, cut short", () => {
    const error = Object.assign(new Error("failed"), { body: "secret" });
    expect(messageOf(error)).toBe("Error: failed");
    expect(messageOf("x".repeat(900))).toHaveLength(500);
    expect(messageOf({ secret: 1 })).toBe("[object Object]");
    expect(messageOf(undefined)).toBeNull();
    expect(withoutQuery("/r?t=abc#x")).toBe("/r");
  });
});
