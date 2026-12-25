import { describe, expect, it, vi } from "vitest";
import { AuthClient } from "./authClient";
import { codeDigits, formatIsraeliMobileInput, israeliMobileE164, PhoneSignIn, PhoneSignInError } from "./phoneSignIn";

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => void map.delete(key),
    setItem: (key, value) => void map.set(key, String(value)),
  };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

describe("israeliMobileE164", () => {
  it.each([
    ["050-1234567", "+972501234567"],
    ["0501234567", "+972501234567"],
    ["050 123 4567", "+972501234567"],
    ["+972 50-123-4567", "+972501234567"],
    ["972541112233", "+972541112233"],
  ])("reads %s", (input, e164) => expect(israeliMobileE164(input)).toBe(e164));

  it.each(["03-1234567", "050123456", "+12025550143", "", "abc"])("refuses %s", (input) =>
    expect(israeliMobileE164(input)).toBeNull(),
  );
});

describe("input helpers", () => {
  it("groups a local number while it is typed", () => {
    expect(formatIsraeliMobileInput("050")).toBe("050");
    expect(formatIsraeliMobileInput("0501")).toBe("050-1");
    expect(formatIsraeliMobileInput("0501234567")).toBe("050-123-4567");
    expect(formatIsraeliMobileInput("050-123-45678")).toBe("050-123-4567");
    expect(formatIsraeliMobileInput("+972501234567")).toBe("+972501234567");
  });

  it("takes only the digits of a pasted code", () => {
    expect(codeDigits("Your code: 123 456")).toBe("123456");
    expect(codeDigits("1234567")).toBe("123456");
  });
});

describe("PhoneSignIn", () => {
  it("starts and verifies through the API", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(
        json(202, {
          challengeId: "c1",
          maskedPhone: "050-***-4567",
          channel: "whatsapp",
          expiresAt: "x",
          resendAfterSeconds: 60,
          codeLength: 6,
        }),
      )
      .mockResolvedValueOnce(json(200, { accessToken: "a", refreshToken: "r", expiresIn: 3600, accountCreated: true }));
    const phone = new PhoneSignIn({ apiUrl: "https://api.example/", fetch });

    expect((await phone.start("050-1234567")).challengeId).toBe("c1");
    expect((await phone.verify("c1", "123456")).accountCreated).toBe(true);
    expect(fetch.mock.calls[0]![0]).toBe("https://api.example/api/v1/auth/phone/start");
    expect(JSON.parse(fetch.mock.calls[1]![1]!.body as string)).toEqual({ challengeId: "c1", code: "123456" });
  });

  it("turns Problem Details into codes, with Retry-After", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(json(429, { code: "phone_sign_in.resend_too_soon" }, { "Retry-After": "42" }))
      .mockResolvedValueOnce(json(400, { code: "phone_sign_in.code_mismatch" }))
      .mockResolvedValueOnce(new Response("<html>", { status: 502 }))
      .mockRejectedValueOnce(new TypeError("offline"));
    const phone = new PhoneSignIn({ apiUrl: "", fetch });

    await expect(phone.start("0501234567")).rejects.toMatchObject({ code: "resend_too_soon", retryAfterSeconds: 42 });
    await expect(phone.verify("c", "000000")).rejects.toMatchObject({ code: "code_mismatch" });
    await expect(phone.verify("c", "000000")).rejects.toMatchObject({ code: "failed" });
    await expect(phone.verify("c", "000000")).rejects.toBeInstanceOf(PhoneSignInError);
  });
});

describe("AuthClient phone sessions", () => {
  const config = {
    cognitoDomain: "",
    clientId: "",
    redirectUri: "http://localhost/auth/callback",
    logoutUri: "http://localhost/",
  };

  it("adopts phone tokens and refreshes them through the API", async () => {
    let now = 1_000_000;
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(json(200, { accessToken: "a2", refreshToken: "r1", expiresIn: 3600 }));
    const auth = new AuthClient({
      config,
      app: "client-web",
      storage: memoryStorage(),
      flowStorage: memoryStorage(),
      fetch,
      phoneApiUrl: "",
      now: () => now,
    });

    auth.adoptPhone({ accessToken: "a1", refreshToken: "r1", expiresIn: 3600 });
    expect(auth.isPhoneSession).toBe(true);
    expect(await auth.getAccessToken()).toBe("a1");

    now += 3_600_000;
    expect(await auth.getAccessToken()).toBe("a2");
    expect(fetch.mock.calls[0]![0]).toBe("/api/v1/auth/phone/refresh");
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toEqual({ refreshToken: "r1" });
  });

  it("signs out when the API refuses the refresh token, and sign-out skips the Hosted UI", async () => {
    let now = 0;
    const redirect = vi.fn();
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(json(401, { code: "auth.unauthorized" }));
    const auth = new AuthClient({
      config,
      app: "client-web",
      storage: memoryStorage(),
      flowStorage: memoryStorage(),
      fetch,
      phoneApiUrl: "",
      redirect,
      now: () => now,
    });

    auth.adoptPhone({ accessToken: "a1", refreshToken: "r1", expiresIn: 60 });
    now += 120_000;
    expect(await auth.getAccessToken()).toBeNull();
    expect(auth.isSignedIn).toBe(false);

    auth.adoptPhone({ accessToken: "a1", refreshToken: "r1", expiresIn: 3600 });
    auth.signOut();
    expect(redirect).toHaveBeenCalledWith("http://localhost/");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("Turnstile on the code request (OPS-1)", () => {
  it("sends the token in X-Turnstile-Token, and no header when there is none", async () => {
    const fetch = vi.fn(async () => json(202, { challengeId: "c" }));
    const api = new PhoneSignIn({ apiUrl: "", fetch });
    await api.start("+972501234567", "token-1");
    await api.start("+972501234567");

    const calls = fetch.mock.calls as unknown as Array<[string, { headers: Record<string, string> }]>;
    expect(calls[0]![1].headers["X-Turnstile-Token"]).toBe("token-1");
    expect(calls[1]![1].headers["X-Turnstile-Token"]).toBeUndefined();
  });

  it.each([
    ["captcha.required", "captcha_failed"],
    ["captcha.failed", "captcha_failed"],
    ["captcha.unavailable", "captcha_unavailable"],
    ["phone_sign_in.budget_exhausted", "unavailable"],
  ])("reads %s as %s", async (problem, code) => {
    const api = new PhoneSignIn({
      apiUrl: "",
      fetch: async () =>
        json(problem.startsWith("captcha.u") || problem.includes("budget") ? 503 : 400, { code: problem, status: 400 }),
    });
    await expect(api.start("+972501234567")).rejects.toEqual(new PhoneSignInError(code as never));
  });
});
