# Background Jobs

> **Inherited from Tempo.** Written for Tempo, a studio-management product, and copied into ProMarket on
> 2026-12-24. The platform-core technical content still applies. Studio features and examples (classes, passes,
> members of a studio) and decisions credited to Tempo's team (for example Kris) do not: the studio vertical is being
> removed ([docs/57](57_Studio_Removal_Plan.md)) and the ProMarket owner decides (CLAUDE.md). For ProMarket see
> [docs/50](50_ProMarket_Overview.md) and docs/51 to 58.

> **Status:** Baseline architecture specification  
> **Audience:** Product, Architecture, Engineering, QA, Security, DevOps, Design, AI coding agents  
> **Scope rule:** The Platform Core remains industry-neutral. Marketplace-specific rules (docs/51 to 56) belong to their own modules unless explicitly classified as shared business capabilities.  
> **Decision policy:** Statements marked **Decision** are normative. Statements marked **Open Decision** require an ADR before implementation.


## 1. Categories

One-time, delayed, recurring, import/export, synchronization, reconciliation, retention and projection.

## 2. Contract

```json
{
  "jobId": "uuid",
  "jobType": "communications.send-notification",
  "version": 1,
  "organizationId": "uuid",
  "scheduledFor": "timestamp",
  "attempt": 0,
  "correlationId": "string",
  "payload": {}
}
```

## 3. Reliability

At-least-once, idempotency, leases, bounded backoff, max attempts, dead letter, cancellation, heartbeat and checkpoints.

## 4. Concurrency

Per job type: global limit, tenant limit, partition key, uniqueness key and lease duration.

## 5. Batch Processing

Bounded pages, checkpoint cursor, page commits, progress, pause/cancel and provider throttle.

## 6. Scheduler

Scheduler enqueues durable work and defines timezone plus misfire policy.

## 7. Operations

Search, inspect, replay, cancel, progress, queue depth and age.

## 8. Initial Jobs

Outbox, webhooks, notification delivery/status, file scan/cleanup, entitlements, billing reconciliation, integration sync and retention.
