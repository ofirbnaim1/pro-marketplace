import type { Schemas } from "@promarket/api-client";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { routes } from "../../app/routes";
import { apiStub, json, problem } from "../../test/api";
import { signedInAuth, signedInOperatorAuth } from "../../test/auth";
import { screenWidth } from "../../test/screens";

let restore: (() => void) | undefined;
afterEach(() => restore?.());

const status = (overrides: Partial<Schemas["OperatorMfaStatus"]> = {}): Schemas["OperatorMfaStatus"] => ({
  required: true,
  enrolled: true,
  verified: true,
  stepUpActive: true,
  recoveryCodesLeft: 10,
  ...overrides,
});

function renderAt(url: string, routesForApi: Record<string, unknown>, width = 1280) {
  restore = screenWidth(width);
  const api = apiStub(routesForApi);
  render(
    <App
      router={createMemoryRouter(routes, { initialEntries: [url] })}
      auth={signedInAuth()}
      operatorAuth={signedInOperatorAuth()}
      apiUrl="https://api.test"
      fetch={api.fetch}
    />,
  );
  return api;
}

const queue = { "GET /api/v1/platform/marketplace/verifications": { items: [] } };

describe("the operator's second factor (SEC-3)", () => {
  it.each([360, 1280])(
    "sets up the authenticator app, shows the recovery codes once, then opens the console, at %i px",
    async (width) => {
      let enrolled = false;
      const api = renderAt(
        "/operator/verifications",
        {
          ...queue,
          "GET /api/v1/platform/mfa": () => json(status({ enrolled, verified: enrolled })),
          "POST /api/v1/platform/mfa/enrollment": json({
            secret: "JBSWY3DPEHPK3PXPJBSWY3DP",
            provisioningUri:
              "otpauth://totp/ProMarket:kris%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DP&issuer=ProMarket",
          }),
          "POST /api/v1/platform/mfa/enrollment/confirm": () => {
            enrolled = true;
            return json({ codes: ["ABCDE-FGHJK", "LMNPQ-RSTUV"] });
          },
        },
        width,
      );

      // Nothing of the console is offered before the app is set up.
      expect(await screen.findByRole("heading", { name: "הפעלת אימות דו־שלבי" })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "מנויים" })).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "התחלה" }));
      expect(await screen.findByText("JBSW Y3DP EHPK 3PXP JBSW Y3DP")).toBeInTheDocument();
      await userEvent.type(screen.getByLabelText(/הקוד מהאפליקציה/), "12");
      await userEvent.click(screen.getByRole("button", { name: "הפעלה" }));
      expect(await screen.findByText("הקלידו את 6 הספרות שמוצגות באפליקציה.")).toBeInTheDocument();

      await userEvent.type(screen.getByLabelText(/הקוד מהאפליקציה/), "3456");
      await userEvent.click(screen.getByRole("button", { name: "הפעלה" }));
      expect(await screen.findByRole("heading", { name: "קודי שחזור" })).toBeInTheDocument();
      expect(screen.getByText("ABCDE-FGHJK")).toBeInTheDocument();
      const confirmed = api.requests.findIndex((r) => r.url.endsWith("/enrollment/confirm"));
      expect(api.bodies[confirmed]).toEqual({ code: "123456" });

      await userEvent.click(screen.getByRole("button", { name: "שמרתי את הקודים" }));
      expect(await screen.findByRole("link", { name: "יומן גישה" })).toBeInTheDocument();
      expect(screen.queryByText("ABCDE-FGHJK")).not.toBeInTheDocument();
    },
    20_000,
  );

  it("asks an enrolled operator for a code, shows a wrong one, and opens on the right one", async () => {
    let verified = false;
    const api = renderAt("/operator/verifications", {
      ...queue,
      "GET /api/v1/platform/mfa": () => json(status({ verified, stepUpActive: verified })),
      "POST /api/v1/platform/mfa/verify": async (request: Request) => {
        const body = (await request.clone().json()) as { code: string };
        if (body.code !== "654321") return problem(400, "operator.mfa_code_invalid");
        verified = true;
        return json(status());
      },
    });

    expect(await screen.findByRole("heading", { name: "אימות דו־שלבי" })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/הקוד מהאפליקציה/), "111111");
    await userEvent.click(screen.getByRole("button", { name: "אימות" }));
    expect(await screen.findByText(/הקוד לא נכון/)).toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText(/הקוד מהאפליקציה/));
    await userEvent.type(screen.getByLabelText(/הקוד מהאפליקציה/), "654321");
    await userEvent.click(screen.getByRole("button", { name: "אימות" }));
    expect(await screen.findByRole("link", { name: "אימות עסקים" })).toBeInTheDocument();
    await waitFor(() => expect(api.requests.some((r) => r.url.includes("/marketplace/verifications"))).toBe(true));
  }, 20_000);

  it("accepts a recovery code in the same field", async () => {
    let verified = false;
    const api = renderAt("/operator/verifications", {
      ...queue,
      "GET /api/v1/platform/mfa": () => json(status({ verified })),
      "POST /api/v1/platform/mfa/verify": () => {
        verified = true;
        return json(status({ recoveryCodesLeft: 9 }));
      },
    });
    await userEvent.type(await screen.findByLabelText(/הקוד מהאפליקציה/), "ABCDE-FGHJK");
    await userEvent.click(screen.getByRole("button", { name: "אימות" }));
    expect(await screen.findByRole("link", { name: "מנויים" })).toBeInTheDocument();
    const sent = api.requests.findIndex((r) => r.url.endsWith("/mfa/verify"));
    expect(api.bodies[sent]).toEqual({ code: "ABCDE-FGHJK" });
  }, 20_000);

  it("offers a fresh code from the header, and never asks when the factor is off (a local run)", async () => {
    renderAt("/operator/verifications", { ...queue, "GET /api/v1/platform/mfa": json(status()) });
    await userEvent.click(await screen.findByRole("button", { name: "אימות מחדש" }));
    const dialog = await screen.findByRole("dialog", { name: "אימות מחדש" });
    expect(within(dialog).getByLabelText(/הקוד מהאפליקציה/)).toBeInTheDocument();
  }, 20_000);

  it("shows the console with no second factor when the API says it is off", async () => {
    renderAt("/operator/verifications", {
      ...queue,
      "GET /api/v1/platform/mfa": json(
        status({ required: false, enrolled: false, verified: false, stepUpActive: false }),
      ),
    });
    expect(await screen.findByRole("link", { name: "אימות עסקים" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "אימות מחדש" })).not.toBeInTheDocument();
  }, 20_000);
});

describe("the operator's access log (SEC-3)", () => {
  const entry: Schemas["OperatorAccessLogEntry"] = {
    id: "0199e5a1-0000-7000-8000-000000000a01",
    occurredAt: "2026-12-25T09:00:00Z",
    operatorEmail: "kris@example.com",
    action: "platformGetOrganization",
    method: "GET",
    route: "/api/v1/platform/organizations/{organizationId}",
    targetType: "organization",
    targetId: "0199e5a1-0000-7000-8000-000000000b01",
    outcome: "allowed",
  };

  it.each([360, 1280])(
    "lists who used which route on which record, at %i px",
    async (width) => {
      renderAt(
        "/operator/access-log",
        {
          "GET /api/v1/platform/mfa": json(status()),
          "GET /api/v1/platform/access-log": {
            items: [entry, { ...entry, id: "0199e5a1-0000-7000-8000-000000000a02", outcome: "step_up_required" }],
            nextBefore: null,
          },
        },
        width,
      );
      const table = await screen.findByRole("table", { name: "יומן גישה של צוות ProMarket" });
      expect(within(table).getAllByText("kris@example.com")).toHaveLength(2);
      expect(within(table).getByText("הותר")).toBeInTheDocument();
      expect(within(table).getByText("נדרש אימות מחדש")).toBeInTheDocument();
      expect(within(table).getAllByText("organization 0199e5a1")).toHaveLength(2);
    },
    20_000,
  );

  it("asks for a fresh code when the log needs one", async () => {
    renderAt("/operator/access-log", {
      "GET /api/v1/platform/mfa": json(status({ stepUpActive: false })),
      "GET /api/v1/platform/access-log": problem(403, "operator.mfa_step_up_required"),
    });
    expect(await screen.findByText(/צריך קוד טרי מהאפליקציה/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole("button", { name: "אימות מחדש" }).length).toBeGreaterThan(0));
  }, 20_000);
});

describe("the operator's security page (SEC-3)", () => {
  it("shows the recovery codes left and new codes once", async () => {
    renderAt("/operator/security", {
      "GET /api/v1/platform/mfa": json(status({ recoveryCodesLeft: 1 })),
      "POST /api/v1/platform/mfa/recovery-codes": json({ codes: ["AAAAA-BBBBB"] }),
    });
    expect(await screen.findByText("נשאר קוד שחזור אחד")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "קודי שחזור חדשים" }));
    expect(await screen.findByText("AAAAA-BBBBB")).toBeInTheDocument();
  }, 20_000);
});
