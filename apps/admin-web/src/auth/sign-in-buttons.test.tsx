import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SignInButtons } from "./SignInButtons";

vi.mock("./AuthProvider", () => ({ useAuth: () => ({ client: { signIn: vi.fn() } }) }));

describe("SignInButtons with phone sign-in on", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("offers the phone screen by default", () => {
    vi.stubEnv("VITE_PHONE_SIGN_IN", "true");
    render(<SignInButtons returnTo="/" />, { wrapper: MemoryRouter });
    expect(screen.getByRole("button", { name: "התחברות או הרשמה עם הטלפון" })).toBeInTheDocument();
  });

  it("opens email sign-in when the visitor chose email and password", () => {
    vi.stubEnv("VITE_PHONE_SIGN_IN", "true");
    render(<SignInButtons returnTo="/" email />, { wrapper: MemoryRouter });
    expect(screen.getByRole("button", { name: "התחברות" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "התחברות או הרשמה עם הטלפון" })).not.toBeInTheDocument();
  });
});
