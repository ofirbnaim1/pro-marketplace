# Notification System

> **Inherited from Tempo.** Written for Tempo, a studio-management product, and copied into ProMarket on
> 2026-12-24. The platform-core technical content still applies. Studio features and examples (classes, passes,
> members of a studio) and decisions credited to Tempo's team (for example Kris) do not: the studio vertical is being
> removed ([docs/57](57_Studio_Removal_Plan.md)) and the ProMarket owner decides (CLAUDE.md). For ProMarket see
> [docs/50](50_ProMarket_Overview.md) and docs/51 to 58.

> **Status:** Baseline architecture specification  
> **Audience:** Product, Architecture, Engineering, QA, Security, DevOps, Design, AI coding agents  
> **Scope rule:** The Platform Core remains industry-neutral. Marketplace-specific rules (docs/51 to 56) belong to their own modules unless explicitly classified as shared business capabilities.  
> **Decision policy:** Statements marked **Decision** are normative. Statements marked **Open Decision** require an ADR before implementation.


## 1. Purpose

Reliable, consent-aware delivery through email, SMS, push, WhatsApp and in-app channels.

## 2. Flow

```mermaid
flowchart LR
    EVENT[Domain Event]
    POLICY[Notification Policy]
    REQUEST[Request]
    TEMPLATE[Template]
    PREF[Consent & Preference]
    ROUTE[Channel Router]
    QUEUE[Queue]
    PROVIDER[Adapter]
    STATUS[Status]

    EVENT --> POLICY --> REQUEST --> TEMPLATE --> PREF --> ROUTE --> QUEUE --> PROVIDER --> STATUS
```

## 3. Template Rules

Versioned, localized, typed variables, tenant branding, validated preview and no executable content.

## 4. Channel Selection

Uses purpose, policy, recipient preference, consent, urgency, provider health and cost. Fallback requires compatible consent.

## 5. Delivery State

```text
Queued → Sending → Accepted → Delivered
                  ↘ Failed → RetryScheduled → DeadLettered
```

## 6. Deduplication

```text
{organizationId}:{notificationType}:{subjectId}:{recipientId}:{occurrence}
```

## 7. Webhooks

Verify, persist inbox, map reference, update idempotently and immediately enforce complaint/opt-out.

## 8. Metrics

Queue latency, delivery, bounce, retry, cost, suppression and provider health.
