# DevOps and Platform Operations

> **Inherited from Tempo.** Written for Tempo, a studio-management product, and copied into ProMarket on
> 2026-12-24. The platform-core technical content still applies. Studio features and examples (classes, passes,
> members of a studio) and decisions credited to Tempo's team (for example Kris) do not: the studio vertical is being
> removed ([docs/57](57_Studio_Removal_Plan.md)) and the ProMarket owner decides (CLAUDE.md). For ProMarket see
> [docs/50](50_ProMarket_Overview.md) and docs/51 to 58.

> **Status:** Baseline architecture specification  
> **Audience:** Product, Architecture, Engineering, QA, Security, DevOps, Design, AI coding agents  
> **Scope rule:** The Platform Core remains industry-neutral. Marketplace-specific rules (docs/51 to 56) belong to their own modules unless explicitly classified as shared business capabilities.  
> **Decision policy:** Statements marked **Decision** are normative. Statements marked **Open Decision** require an ADR before implementation.


## 1. Principles

Infrastructure as code, immutable artifacts, automated delivery, least privilege, isolation, observable releases and tested recovery.

## 2. CI

Restore → lint → compile → unit → architecture → scans → build → integration → SBOM → sign → publish.

## 3. CD

Expand migration → deploy → smoke → metrics → gradual enablement → backfill → validation → contract later.

## 4. Managed Infrastructure

PostgreSQL, Redis, queue, object storage, secrets, certificates, CDN/WAF and observability.

## 5. Secrets

Central manager, workload identity, rotation, environment separation and audit.

## 6. Observability

Structured logs, metrics, traces and business/job telemetry with correlation IDs. All of it inside the free tiers
(ADR-0021); what exists, as of PERF-1 (2026-12-25, docs/perf/load-test-2026-12.md):

| Signal | What | Where |
|---|---|---|
| Logs | Compact JSON (Serilog) to CloudWatch Logs, retention per environment (14 days dev, 90 prod). One request line per request: method, path without the query, status, time, `correlationId`. ASP.NET Core's own lines only from Warning up (PERF-1: they were four extra lines a request) | `Program.cs`, `lambda-defaults.ts` |
| Business events | The request line of the marketplace's flows carries `Event` (`<flow>.<outcome>`, e.g. `inquiry.create.ok`, `phone_sign_in.verify.rejected`, `billing.webhook.server_error`), `Outcome` (ok, rejected, limited, server_error) and `ProblemCode`. Any other 5xx is `http.server_error`. Only the endpoint's name, the status and a fixed code: no body, query, phone, email or account id | `MarketEvents.cs`, `Problems.cs` |
| Worker | Each handler logs what it did; a failed message or daily job logs `Event=job.failed` and goes back to the queue (then the dead-letter queue) | `SqsMessageDispatcher.cs` |
| App errors | Both apps report uncaught errors and unhandled rejections to `POST /api/v1/public/client-errors` (production builds only, at most five a page load, one per distinct error, none offline). The API scrubs the text (emails, long numbers, tokens, query strings), logs one Warning line, stores nothing; 120 a minute and 30 an hour per address. No error-tracking SaaS | `client-errors.ts`, `ClientErrorEndpoints.cs` |
| Log metrics | CloudWatch Logs metric filters (free) in namespace `ProMarket/App`: `ApiServerErrors`, `PhoneSignInFailures`, `BillingWebhookFailures`, `JobFailures`, `ClientErrors`. No default value and no dimensions, so a metric is published only when something matches; with Neon's metric, six of the ten free custom metrics | `observability-stack.ts` (`LOG_EVENT_METRICS`) |
| Dashboard | One dashboard (free: up to 50 metrics): API Gateway, API duration, Lambda errors, throttles and concurrency, the work queue, daily jobs and canary, Scheduler, Neon, and a row for the log metrics above | `observability-stack.ts` |
| Alarms | Production has exactly the ten free alarms (ADR-0012): Lambda errors and throttles, API p99, work DLQ and oldest message, Neon free limit, SES bounce and complaint, CloudFront 5xx, canary. Development has none | `alarm-budget.test.ts` |
| More alarms (off) | `observability.logEventAlarmsEnabled` adds four alarms on the log metrics: API 5xx (5 in 5 min), phone sign-in failures (30 in 15 min), billing webhook failures (1 in an hour), failed jobs (1 in an hour). They are beyond the free ten, **$0.10 a month each**, so they stay off until the owner approves. A failed job already reaches the DLQ alarm after its retries | `environment-config.ts` |
| Tracing | X-Ray active tracing where `enableTracing` (free tier: 100,000 traces a month) | `lambda-defaults.ts` |
| Cold starts | The API's cold-start timeline (`ColdStart`) and, in development, Lambda's REPORT lines | `ColdStartMiddleware.cs` |

Reading the events: CloudWatch Logs Insights, e.g. `filter Event like /phone_sign_in/ | stats count() by Event, ProblemCode`.

## 7. SLOs

Authentication availability, API latency, queue age, webhook processing, job success and file availability.

## 8. Incidents

Severity, on-call, runbooks, communication, timeline, postmortem and tracked remediation.

## 9. Disaster Recovery

RPO/RTO, restore drills, queue replay, object recovery, DNS/cert recovery and provider continuity.
