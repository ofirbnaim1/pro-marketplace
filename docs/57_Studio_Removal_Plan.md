# Studio Removal Plan

> **Status:** Plan, 2026-12-24. The first commit of this repository is Tempo's code at `605099b` (2026-12-14),
> renamed to ProMarket, with the studio vertical still inside. It is removed in the small PRs below, each green in CI
> (the five jobs of `pull-request.yml`) before the next one starts. .NET is verified by CI, not by hand.

## Why in steps

The studio vertical touches other modules: Marketing reads sessions for the public page and stories, Notifications sends
class reminders, People holds the health declaration and buddies, the Worker runs the scheduling daily job, and the
reports read bookings. Removing everything in one PR would mix dozens of compile errors with real decisions. Each step
removes one slice and its tests, and leaves the build green.

## Steps

| PR | Removes | Keeps or replaces |
|---|---|---|
| SR-1 | Client app studio screens: `features/member` booking, classes, passes, room map, buddies, health declaration, milestones, "I'm in", check-in QR; `features/public` class pages | Sign-in, account, inbox, notifications, profile, install, consent, delete account |
| SR-2 | Console studio screens: `features/schedule`, `passes`, `members` (studio parts), `today` (studio parts), `publish` stories, `studios` switcher | People, roles, invitations, ownership, audit, settings, import, tags, help, security |
| SR-3 | API endpoints: Booking, Checkin, Class, Instructor, Pass, PassImport, Progress, Schedule, Spot, Buddy, HealthDeclaration, Insight, Home (member home), Report (studio report) and their contracts | Account, Billing, Brand (until rebranding decides), Consent, Health (service health), Invitation, Marketing links, Media, Notification, Organization, Ownership, People, PeopleImport, PersonLifecycle, Platform, Role, Support, TagsAndNotes, PublicStudio (becomes the business page in docs/52) |
| SR-4 | Platform: `Modules/Scheduling`, `People/Application/BuddyService.cs`, `HealthDeclarationService.cs`, `People/Domain/HealthForms.cs`, `People/Infrastructure/Health*`; Worker `Consumers/Scheduling`; Marketing's session reads and story generator | Marketing's public page, share links, sources and QR |
| SR-5 | Tests for the removed code: `UnitTests/Scheduling`, integration flows Checkin, Spot, StudioSchedule, MemberStageB, Insight, Home, PublicOffer/Products, StorySuggestions; e2e specs for removed screens | All platform tests |
| SR-6 | Database: a new baseline migration `0001_baseline.sql` generated from the platform schemas only (identity, organizations, people without health, billing, notifications, media, marketing links, audit, platform_admin, retention), replacing Tempo's 0001 to 0045 (with M-1's marketplace schema). Safe because no ProMarket database exists yet | The migrator and its tests |
| SR-7 | Docs: remove studio wording from docs 01 to 28 where it misleads; README; OpenAPI clean-up | ADRs stay as history |

SR-7 as built (2026-12-25): the OpenAPI contract, `ProMarket.Contracts`, the generated client and both apps no longer
carry the inbox session fields, link session/offer targets, booking counts, public page product fields or rewards;
the notification catalog is the inquiry and review kinds; migration 0131 drops `notifications.reminder_switches` and
the reminder columns of `notifications.studio_settings`. Kept on purpose: the public `studios` paths and `/s/<slug>`
(the customer app's own-business shell and join/link/brand/manifest calls use them), the `marketing.links.target_kind`
column and the `bookings` preference group id. Docs 01 to 28 wording is still to do.

## Done when

No reference to scheduling, sessions, classes, passes, bookings, waitlists, check-in, spots, buddies or health
declarations remains outside docs/ADR history; the five CI jobs are green; the client and console apps build within
their bundle budgets.
