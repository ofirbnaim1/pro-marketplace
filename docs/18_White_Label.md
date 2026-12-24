# White-Label Architecture

> **Inherited from Tempo.** Written for Tempo, a studio-management product, and copied into ProMarket on
> 2026-12-24. The platform-core technical content still applies. Studio features and examples (classes, passes,
> members of a studio) and decisions credited to Tempo's team (for example Kris) do not: the studio vertical is being
> removed ([docs/57](57_Studio_Removal_Plan.md)) and the ProMarket owner decides (CLAUDE.md). For ProMarket see
> [docs/50](50_ProMarket_Overview.md) and docs/51 to 58.

> **Status:** Baseline architecture specification  
> **Audience:** Product, Architecture, Engineering, QA, Security, DevOps, Design, AI coding agents  
> **Scope rule:** The Platform Core remains industry-neutral. Marketplace-specific rules (docs/51 to 56) belong to their own modules unless explicitly classified as shared business capabilities.  
> **Decision policy:** Statements marked **Decision** are normative. Statements marked **Open Decision** require an ADR before implementation.


## 1. Goal

Tenant branding with accessibility, security and maintainability guardrails.

## 2. Brand Model

Display name, logos, icon, approved colors, theme, locale, legal links, sender profile, custom-domain status and version.

## 3. Resolution

```text
Platform Defaults
→ Vertical Defaults
→ Organization Brand
→ User Preference
→ Accessibility Guardrails
```

## 4. Allowed

Approved assets, constrained palette, name, font preset, email assets, custom domain and localized links.

## 5. Forbidden

Arbitrary JS/CSS, inaccessible contrast, hidden security/legal controls, authorization changes and unreviewed trackers.

## 6. Custom Domain

Request → DNS verification → ownership verification → TLS → routing → renewal monitoring.

## 7. Assets

Validate, optimize, generate variants, remove metadata, version URLs and fallback safely.
