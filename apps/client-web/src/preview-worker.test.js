import { describe, expect, it, vi } from "vitest";
import worker, { createHandler, escapeHtml, studioRedirect } from "../public/_worker.js";

const API = "https://api.example";
// Built by concatenation so no literal script tag sits in the source.
const HOSTILE = "<" + "script>alert(1)</" + 'script>"';

function setup() {
  const fetchFn = vi.fn(async () => new Response("{}", { status: 404 }));
  const assets = vi.fn(async () => new Response("static app", { status: 200, headers: { "x-from": "assets" } }));
  const handler = createHandler({ apiBase: API, fetchFn });
  const call = (path, method = "GET") =>
    handler.fetch(new Request(`https://app.example${path}`, { method }), { ASSETS: { fetch: assets } });
  return { call, assets, fetchFn };
}

describe("escapeHtml", () => {
  it("escapes markup", () => {
    expect(escapeHtml(HOSTILE)).toBe("&lt;script&gt;alert(1)&lt;/script&gt;&quot;");
  });
});

describe("old studio links (docs/57 SR-7)", () => {
  it.each([
    ["/s/demo-studio", "/p/demo-studio"],
    ["/s/demo-studio/", "/p/demo-studio"],
    ["/s/demo-studio/login", "/p/demo-studio"],
    ["/s/demo-studio/c/11111111-2222-3333-4444-555555555555", "/p/demo-studio"],
  ])("sends %s to %s", (from, to) => expect(studioRedirect(from)).toBe(to));

  it.each(["/", "/s", "/s/", "/s/Demo", "/s/-bad", "/p/demo-studio", "/search"])("leaves %s alone", (path) =>
    expect(studioRedirect(path)).toBeNull(),
  );

  it("answers 301 to the business page, without the old query and without calling the API", async () => {
    const { call, assets, fetchFn } = setup();
    const res = await call("/s/demo-studio/?src=abc123");
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("https://app.example/p/demo-studio");
    expect(assets).not.toHaveBeenCalled();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("redirects even when the API base was not injected", async () => {
    const assets = vi.fn(async () => new Response("app"));
    const res = await worker.fetch(new Request("https://app.example/s/demo-studio/"), { ASSETS: { fetch: assets } });
    expect(res.status).toBe(301);
    expect(assets).not.toHaveBeenCalled();
  });

  it("passes other methods and other paths to the static app", async () => {
    const { call, assets } = setup();
    expect((await call("/s/demo-studio/", "POST")).headers.get("x-from")).toBe("assets");
    expect((await call("/favicon.svg")).headers.get("x-from")).toBe("assets");
    expect(assets).toHaveBeenCalledTimes(2);
  });
});
