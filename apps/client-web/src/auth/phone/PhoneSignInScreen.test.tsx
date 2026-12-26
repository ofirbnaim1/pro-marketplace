import { PhoneSignInError, type PhoneChallenge, type PhoneTokens } from "@promarket/api-client/auth";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PhoneSignInScreen, phoneErrorText, type PhoneSignInApi } from "./PhoneSignInScreen";

const challenge: PhoneChallenge = {
  challengeId: "c-1",
  maskedPhone: "050-***-5678",
  channel: "whatsapp",
  expiresAt: "2026-12-25T08:05:00Z",
  resendAfterSeconds: 60,
  codeLength: 6,
};
const tokens: PhoneTokens = { accessToken: "a", refreshToken: "r", expiresIn: 3600, accountCreated: true };

function setup(overrides: Partial<PhoneSignInApi> = {}, tickMs = 1000) {
  const api: PhoneSignInApi = {
    start: vi.fn().mockResolvedValue(challenge),
    verify: vi.fn().mockResolvedValue(tokens),
    ...overrides,
  };
  const onSignedIn = vi.fn();
  render(
    <PhoneSignInScreen api={api} title="התחברות" subtitle="קוד ב־WhatsApp" onSignedIn={onSignedIn} tickMs={tickMs} />,
  );
  return { api, onSignedIn, user: userEvent.setup() };
}

const boxes = () => screen.getAllByRole("textbox", { name: /ספרה/ });

async function toCodeStep(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/מספר נייד/), "0502345678");
  await user.click(screen.getByRole("button", { name: "שליחת קוד" }));
  await screen.findByText(/שלחנו קוד/);
}

describe("PhoneSignInScreen", () => {
  it("formats the number, sends it, and signs in when the sixth digit is typed", async () => {
    const { api, onSignedIn, user } = setup();
    await user.type(screen.getByLabelText(/מספר נייד/), "0502345678");
    expect(screen.getByLabelText(/מספר נייד/)).toHaveValue("050-234-5678");
    await user.click(screen.getByRole("button", { name: "שליחת קוד" }));

    expect(await screen.findByText("050-***-5678")).toBeInTheDocument();
    // No Turnstile site key in tests: local development sends an empty token (OPS-1).
    expect(api.start).toHaveBeenCalledWith("050-234-5678", "");
    expect(boxes()).toHaveLength(6);
    expect(boxes()[0]).toHaveFocus();

    await user.keyboard("123456");
    await waitFor(() => expect(api.verify).toHaveBeenCalledWith("c-1", "123456"));
    expect(onSignedIn).toHaveBeenCalledWith(tokens);
  });

  it("refuses an obvious typo without calling the API", async () => {
    const { api, user } = setup();
    await user.type(screen.getByLabelText(/מספר נייד/), "03123");
    await user.click(screen.getByRole("button", { name: "שליחת קוד" }));
    expect(screen.getByText(phoneErrorText("phone_invalid"))).toBeInTheDocument();
    expect(api.start).not.toHaveBeenCalled();
  });

  it("takes a pasted code whole", async () => {
    const { api, user } = setup();
    await toCodeStep(user);
    await user.click(boxes()[0]!);
    await user.paste("Your ProMarket code: 654 321");
    await waitFor(() => expect(api.verify).toHaveBeenCalledWith("c-1", "654321"));
  });

  it("goes back a box on Backspace", async () => {
    const { user } = setup();
    await toCodeStep(user);
    await user.keyboard("12");
    expect(boxes()[2]).toHaveFocus();
    await user.keyboard("{Backspace}");
    expect(boxes()[1]).toHaveFocus();
    expect(boxes()[1]).toHaveValue("");
  });

  it("says a wrong code, empties the boxes and lets the person try again", async () => {
    const verify = vi.fn().mockRejectedValueOnce(new PhoneSignInError("code_mismatch")).mockResolvedValueOnce(tokens);
    const { onSignedIn, user } = setup({ verify });
    await toCodeStep(user);
    await user.keyboard("111111");
    expect(await screen.findByText(phoneErrorText("code_mismatch"))).toBeInTheDocument();
    for (const box of boxes()) expect(box).toHaveValue("");
    await user.keyboard("222222");
    await waitFor(() => expect(onSignedIn).toHaveBeenCalled());
  });

  it("closes the boxes after too many wrong codes until a new code comes", async () => {
    const { user } = setup({ verify: vi.fn().mockRejectedValue(new PhoneSignInError("too_many_attempts")) });
    await toCodeStep(user);
    await user.keyboard("111111");
    expect(await screen.findByText(phoneErrorText("too_many_attempts"))).toBeInTheDocument();
    for (const box of boxes()) expect(box).toBeDisabled();
  });

  it("counts down before a new code can be asked for, then sends one", async () => {
    const start = vi.fn().mockResolvedValue({ ...challenge, resendAfterSeconds: 2 });
    const { user } = setup({ start }, 10);
    await toCodeStep(user);
    expect(screen.getByRole("button", { name: /קוד חדש בעוד/ })).toBeDisabled();
    const resend = await screen.findByRole("button", { name: "שליחת קוד חדש" });
    await act(async () => {
      await user.click(resend);
    });
    expect(start).toHaveBeenCalledTimes(2);
    expect(await screen.findByText("שלחנו קוד חדש.")).toBeInTheDocument();
  });

  it("shows the wait the API asks for and a delivery failure", async () => {
    const start = vi
      .fn()
      .mockRejectedValueOnce(new PhoneSignInError("resend_too_soon", 42))
      .mockRejectedValueOnce(new PhoneSignInError("delivery_failed"));
    const { user } = setup({ start });
    await user.type(screen.getByLabelText(/מספר נייד/), "0502345678");
    await user.click(screen.getByRole("button", { name: "שליחת קוד" }));
    expect(await screen.findByText(/בעוד 42 שניות/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "שליחת קוד" }));
    expect(await screen.findByText(phoneErrorText("delivery_failed"))).toBeInTheDocument();
  });

  it("tells a developer where the local code is, and can change the number", async () => {
    const { user } = setup({ start: vi.fn().mockResolvedValue({ ...challenge, channel: "local" }) });
    await toCodeStep(user);
    expect(screen.getByText(/בטרמינל של ה־API/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "שינוי מספר" }));
    expect(screen.getByLabelText(/מספר נייד/)).toHaveValue("050-234-5678");
  });
});
