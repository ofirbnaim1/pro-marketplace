import { AuthClient, type AuthConfig, type Session } from "@promarket/api-client/auth";

export const testAuthConfig: AuthConfig = {
  cognitoDomain: "https://promarket-test.auth.eu-central-1.amazoncognito.com",
  clientId: "test-client",
  redirectUri: "http://localhost:5173/auth/callback",
  logoutUri: "http://localhost:5173/",
};

/** An in-memory Web Storage, so tests never share window.localStorage. */
export function memoryStorage(entries: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(entries));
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

export function sessionStorageWith(session: Session): Storage {
  return memoryStorage({ "promarket.admin-web.session": JSON.stringify(session) });
}

/** An AuthClient that is already signed in, with a token valid for an hour. */
export function signedInAuth(overrides: Partial<ConstructorParameters<typeof AuthClient>[0]> = {}): AuthClient {
  return new AuthClient({
    config: testAuthConfig,
    app: "admin-web",
    storage: sessionStorageWith({
      accessToken: "access-1",
      refreshToken: "refresh-1",
      expiresAt: Date.now() + 3_600_000,
    }),
    flowStorage: memoryStorage(),
    redirect: () => {},
    ...overrides,
  });
}

export function signedOutAuth(overrides: Partial<ConstructorParameters<typeof AuthClient>[0]> = {}): AuthClient {
  return new AuthClient({
    config: testAuthConfig,
    app: "admin-web",
    storage: memoryStorage(),
    flowStorage: memoryStorage(),
    redirect: () => {},
    ...overrides,
  });
}

export const testOperatorAuthConfig: AuthConfig = {
  cognitoDomain: "https://promarket-test-ops.auth.eu-central-1.amazoncognito.com",
  clientId: "test-operator-client",
  redirectUri: "http://localhost:5173/operator/auth/callback",
  logoutUri: "http://localhost:5173/operator/login",
};

/** The operator's own session (the operator pool, task OPS-1), signed in with a token valid for 15 minutes. */
export function signedInOperatorAuth(overrides: Partial<ConstructorParameters<typeof AuthClient>[0]> = {}): AuthClient {
  return new AuthClient({
    config: testOperatorAuthConfig,
    app: "admin-web-operator",
    storage: memoryStorage({
      "promarket.admin-web-operator.session": JSON.stringify({
        accessToken: "operator-access-1",
        refreshToken: "operator-refresh-1",
        expiresAt: Date.now() + 900_000,
      }),
    }),
    flowStorage: memoryStorage(),
    redirect: () => {},
    ...overrides,
  });
}

export function signedOutOperatorAuth(
  overrides: Partial<ConstructorParameters<typeof AuthClient>[0]> = {},
): AuthClient {
  return new AuthClient({
    config: testOperatorAuthConfig,
    app: "admin-web-operator",
    storage: memoryStorage(),
    flowStorage: memoryStorage(),
    redirect: () => {},
    ...overrides,
  });
}
