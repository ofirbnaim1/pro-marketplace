# CRM Architecture

> **Inherited from Tempo.** Written for Tempo, a studio-management product, and copied into ProMarket on
> 2026-12-24. The platform-core technical content still applies. Studio features and examples (classes, passes,
> members of a studio) and decisions credited to Tempo's team (for example Kris) do not: the studio vertical is being
> removed ([docs/57](57_Studio_Removal_Plan.md)) and the ProMarket owner decides (CLAUDE.md). For ProMarket see
> [docs/50](50_ProMarket_Overview.md) and docs/51 to 58.

> **Status:** Baseline architecture specification  
> **Audience:** Product, Architecture, Engineering, QA, Security, DevOps, Design, AI coding agents  
> **Scope rule:** The Platform Core remains industry-neutral. Marketplace-specific rules (docs/51 to 56) belong to their own modules unless explicitly classified as shared business capabilities.  
> **Decision policy:** Statements marked **Decision** are normative. Statements marked **Open Decision** require an ADR before implementation.


## 1. Classification

CRM is a shared business capability. Core provides Person, OrganizationPerson, ContactPoint, Consent and Audit.

## 2. Entities

- Lead.
- PipelineDefinition.
- PipelineStage.
- LeadStageHistory.
- CRMTask.
- Interaction.
- SegmentDefinition.
- SourceAttribution.
- ConversionRecord.
- DuplicateCandidate.

## 3. Lifecycle

Normalized state:

```text
Open → Qualified → Converted
  ↘ Disqualified
```

Organization-specific stages map to normalized categories.

## 4. Conversion

- detect existing person candidates.
- require explicit link/merge.
- create/link OrganizationPerson.
- preserve lead history.
- create conversion record.
- publish event.
- avoid duplicate vertical client profiles.

## 5. Tasks

Task includes subject, assignee, due date, priority, status and audit.

## 6. Notes and Interactions

Versioned/edit history, visibility classification, sanitized rich text and references to messages/calls/meetings. Sensitive vertical notes stay outside generic CRM.

## 7. Segmentation

Allowlisted expression model, never raw SQL.

## 8. Events

LeadCreated, LeadStageChanged, LeadConverted, CrmTaskCreated, CrmTaskCompleted and DuplicateCandidateDetected.

## 9. Security

Consent before marketing, explicit private-note permission, audited export and suppression checks for bulk communication.
