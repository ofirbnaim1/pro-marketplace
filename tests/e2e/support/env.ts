import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Where the suite runs. The journeys (specs/journeys) drive a whole local stack that Playwright starts itself with
 * `tools/local/dev-all.mjs --reset` (docs/local-run/README.md): a fresh database with the demo seed, the API with the
 * local sign-in page, phone sign-in codes in its log and local pictures, and both apps on their Vite dev servers.
 * Nothing here is a secret and nothing reaches AWS.
 *
 * The ports default to their own values, apart from `pnpm dev:all` (5080, 5173, 5174), so a developer's running stack
 * is never reset by the suite. Each can be changed with the same variables dev-all reads.
 */

export const e2eRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
export const repoRoot = join(e2eRoot, "..", "..");

const port = (name: string, fallback: number) => Number(process.env[name] ?? fallback);

export const apiPort = port("PROMARKET_API_PORT", 5090);
export const adminPort = port("PROMARKET_ADMIN_PORT", 5183);
export const clientPort = port("PROMARKET_CLIENT_PORT", 5184);

export const apiUrl = `http://localhost:${apiPort}`;
export const adminUrl = process.env.E2E_ADMIN_URL ?? `http://localhost:${adminPort}`;
export const clientUrl = process.env.E2E_CLIENT_URL ?? `http://localhost:${clientPort}`;

/** The suite's own pictures folder and demo state, apart from `.local` of `pnpm dev:all`. */
export const stackDir = join(e2eRoot, ".stack");

/**
 * The stack's combined output: the API writes each phone sign-in code there (`LOCAL PHONE SIGN-IN CODE for ...`), and
 * the journeys read the code from it the way a developer reads it in the terminal. With `E2E_REUSE_STACK=1` the suite
 * uses a stack that already runs; point `E2E_STACK_LOG` at its output.
 */
export const stackLog = process.env.E2E_STACK_LOG ?? join(stackDir, "stack.log");

/**
 * A short tag for this run (set once in the config, inherited by the workers), so names, phones and slugs the
 * journeys create never meet those of an earlier run on a reused database.
 */
export const runTag = (process.env.E2E_RUN_TAG ??= String(Date.now() % 10_000).padStart(4, "0"));
