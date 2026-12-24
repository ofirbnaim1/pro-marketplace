# Platform Billing Architecture

> **Inherited from Tempo.** Written for Tempo, a studio-management product, and copied into ProMarket on
> 2026-12-24. The platform-core technical content still applies. Studio features and examples (classes, passes,
> members of a studio) and decisions credited to Tempo's team (for example Kris) do not: the studio vertical is being
> removed ([docs/57](57_Studio_Removal_Plan.md)) and the ProMarket owner decides (CLAUDE.md). For ProMarket see
> [docs/50](50_ProMarket_Overview.md) and docs/51 to 58.

> **Status:** Baseline architecture specification  
> **Audience:** Product, Architecture, Engineering, QA, Security, DevOps, Design, AI coding agents  
> **Scope rule:** The Platform Core remains industry-neutral. Marketplace-specific rules (docs/51 to 56) belong to their own modules unless explicitly classified as shared business capabilities.  
> **Decision policy:** Statements marked **Decision** are normative. Statements marked **Open Decision** require an ADR before implementation.


## 1. Scope

ProMarket charging organizations for SaaS access. Merchant/client payments are separate.

## 2. Model

```mermaid
erDiagram
    BILLING_ACCOUNT ||--o{ PLATFORM_SUBSCRIPTION : owns
    PLATFORM_SUBSCRIPTION }o--|| PLAN_VERSION : uses
    PLAN_VERSION ||--o{ PLAN_ENTITLEMENT : grants
    PLATFORM_SUBSCRIPTION ||--o{ SUBSCRIPTION_CHANGE : records
```

Entities:

- BillingAccount.
- PlatformSubscription.
- Product.
- Plan.
- PlanVersion.
- Price.
- Trial.
- AddOn.
- SubscriptionChange.
- BillingProviderReference.

## 3. Subscription States

```text
Draft → Trialing → Active → PastDue → GracePeriod → Restricted → Canceled
```

State defines access, dunning, notifications, retention and reactivation.

## 4. Provider Flow

Signed webhook → durable inbox → queue → idempotent normalization → subscription state → entitlement recalculation.

## 5. Entitlements

Billing events trigger versioned entitlement snapshot updates. Product code asks the entitlement service, never the plan name.

## 6. Reconciliation

Scheduled job compares provider and internal state, reports mismatch and applies safe corrections.

## 7. Security

No raw card data. Hosted/tokenized flows. Separate billing permissions. Audit manual changes and protect webhook secrets.
