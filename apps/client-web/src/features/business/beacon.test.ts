import type { ProMarketClient } from "@promarket/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../../account/account";
import { sendBeacon } from "./beacon";

function fakeApi() {
  const post = vi.fn().mockResolvedValue({ response: { status: 204 } });
  return { api: { POST: post } as unknown as ProMarketClient, post };
}

const staffOf = (slug: string) => ({ memberships: [{ status: "active", organization: { slug } }] }) as unknown as Me;

describe("the page-visit beacon (GROW-1)", () => {
  beforeEach(() => sessionStorage.clear());

  it("counts a view and a contact start separately, each once per session", () => {
    const { api, post } = fakeApi();
    sendBeacon(api, "mizug-hasharon", "view");
    sendBeacon(api, "mizug-hasharon", "view");
    sendBeacon(api, "mizug-hasharon", "contact");
    sendBeacon(api, "mizug-hasharon", "contact");
    sendBeacon(api, "other-business", "view");

    expect(post.mock.calls.map(([path, init]) => [path, init.params.path.slug, init.params.query.event])).toEqual([
      ["/api/v1/public/businesses/{slug}/view", "mizug-hasharon", "view"],
      ["/api/v1/public/businesses/{slug}/view", "mizug-hasharon", "contact"],
      ["/api/v1/public/businesses/{slug}/view", "other-business", "view"],
    ]);
  });

  it("does not count the business's own staff, when the app knows them", () => {
    const { api, post } = fakeApi();
    sendBeacon(api, "mizug-hasharon", "view", staffOf("mizug-hasharon"));
    expect(post).not.toHaveBeenCalled();
    sendBeacon(api, "mizug-hasharon", "view", staffOf("another-one"));
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("never throws, whatever the network does", async () => {
    const post = vi.fn().mockRejectedValue(new Error("offline"));
    expect(() => sendBeacon({ POST: post } as unknown as ProMarketClient, "mizug-hasharon", "view")).not.toThrow();
    await Promise.resolve();
  });
});
