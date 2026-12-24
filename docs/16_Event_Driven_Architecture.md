# Event-Driven Architecture

> **Inherited from Tempo.** Written for Tempo, a studio-management product, and copied into ProMarket on
> 2026-12-24. The platform-core technical content still applies. Studio features and examples (classes, passes,
> members of a studio) and decisions credited to Tempo's team (for example Kris) do not: the studio vertical is being
> removed ([docs/57](57_Studio_Removal_Plan.md)) and the ProMarket owner decides (CLAUDE.md). For ProMarket see
> [docs/50](50_ProMarket_Overview.md) and docs/51 to 58.

> **Status:** Baseline architecture specification  
> **Audience:** Product, Architecture, Engineering, QA, Security, DevOps, Design, AI coding agents  
> **Scope rule:** The Platform Core remains industry-neutral. Marketplace-specific rules (docs/51 to 56) belong to their own modules unless explicitly classified as shared business capabilities.  
> **Decision policy:** Statements marked **Decision** are normative. Statements marked **Open Decision** require an ADR before implementation.


## 1. Event Types

- Domain Event.
- Integration Event.
- Command Message.
- Provider Event.

## 2. Outbox

Aggregate and outbox saved atomically. Publisher sends at least once. Consumer is idempotent.

## 3. Envelope

```json
{
  "eventId": "uuid",
  "eventType": "organization.member.invited",
  "schemaVersion": 1,
  "occurredAt": "timestamp",
  "organizationId": "uuid|null",
  "correlationId": "string",
  "causationId": "uuid|null",
  "actor": {"type": "user", "id": "uuid"},
  "data": {}
}
```

## 4. Rules

Past tense facts, immutable payloads, duplicate tolerance, no producer-to-consumer dependency, minimal sensitive data and versioned schema.

## 5. Ordering

No global ordering. Partition by subject where necessary, include aggregate version and reconcile gaps.

## 6. Sagas

Only for long-running multi-module flows. Persist saga state, deadlines and compensations.

## 7. Dead Letters

Searchable by tenant, handler, attempts, error, correlation and replay status.
