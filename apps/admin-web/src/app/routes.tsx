import { type RouteObject } from "react-router";
import { RequireAccount } from "../account/RequireAccount";
import { CallbackPage } from "../auth/CallbackPage";
import { OperatorRoot } from "../auth/operator/OperatorSignIn";
import { RequireAuth } from "../auth/RequireAuth";
import { ConsoleLayout } from "../features/console/ConsoleLayout";
import { HomeRedirect } from "../features/businesses/HomeRedirect";
import { lazyScreen } from "./lazyScreen";
import { NotFoundPage } from "./NotFoundPage";

// docs/06 section 5: /login, /select-organization, /o/:organizationSlug/...
// Every page is its own chunk (board #511, S-3); the frame, the guards and the sign-in callback stay in the entry.
export const routes: RouteObject[] = [
  {
    element: <RequireAuth />,
    children: [
      {
        // POST /api/v1/session first: it creates the account on the first sign-in (docs/26 section 2.3).
        element: <RequireAccount />,
        children: [
          { path: "/", element: <HomeRedirect /> },
          {
            path: "/select-organization",
            ...lazyScreen(() => import("../features/businesses/SelectBusinessPage"), "SelectBusinessPage"),
          },
          // The account, not a studio: two-step sign-in setup (docs/27 section 3.6).
          {
            path: "/account/security",
            ...lazyScreen(() => import("../features/security/SecurityPage"), "SecurityPage"),
          },
          {
            path: "/o/:slug",
            element: <ConsoleLayout />,
            children: [
              { index: true, ...lazyScreen(() => import("../features/members/MembersPage"), "MembersPage") },
              { path: "today", ...lazyScreen(() => import("../features/today/TodayPage"), "TodayPage") },
              // The business's inquiries and their chat (docs/51 section 3.2, task M-5).
              {
                path: "inquiries",
                ...lazyScreen(() => import("../features/inquiries/InquiriesPage"), "InquiriesPage"),
              },
              // Reports customers filed about the business's jobs (task TRUST-1, docs/55 section 9).
              {
                path: "complaints",
                ...lazyScreen(() => import("../features/complaints/ComplaintsPage"), "ComplaintsPage"),
              },
              {
                path: "inquiries/:inquiryId",
                ...lazyScreen(() => import("../features/inquiries/InquiryPage"), "InquiryPage"),
              },
              // The professional's business page editor and first-run onboarding (docs/51 journey 2.2, M-2 console).
              {
                path: "business",
                ...lazyScreen(() => import("../features/business/BusinessPageEditor"), "BusinessPageEditor"),
              },
              { path: "start", ...lazyScreen(() => import("../features/business/OnboardingPage"), "OnboardingPage") },
              {
                path: "invitations",
                ...lazyScreen(() => import("../features/invitations/InvitationsPage"), "InvitationsPage"),
              },
              { path: "roles", ...lazyScreen(() => import("../features/roles/RolesPage"), "RolesPage") },
              { path: "people", ...lazyScreen(() => import("../features/people/PeoplePage"), "PeoplePage") },
              { path: "people/import", ...lazyScreen(() => import("../features/import/ImportPage"), "ImportPage") },
              { path: "people/:personId", ...lazyScreen(() => import("../features/people/PersonPage"), "PersonPage") },
              {
                path: "duplicates",
                ...lazyScreen(() => import("../features/people/DuplicatesPage"), "DuplicatesPage"),
              },
              { path: "settings", ...lazyScreen(() => import("../features/settings/SettingsPage"), "SettingsPage") },
              { path: "help", ...lazyScreen(() => import("../features/help/HelpPage"), "HelpPage") },
              {
                path: "settings/templates/:kind",
                ...lazyScreen(() => import("../features/settings/TemplatePage"), "TemplatePage"),
              },
              { path: "audit", ...lazyScreen(() => import("../features/audit/AuditPage"), "AuditPage") },
              // The business's subscription (docs/53, task M-9).
              { path: "billing", ...lazyScreen(() => import("../features/billing/BillingPage"), "BillingPage") },
              // "הכללים שלך": what the business must know, from the terms and the code's rules (task LEGAL-1).
              { path: "rules", ...lazyScreen(() => import("../features/rules/RulesPage"), "RulesPage") },
              // Reviews, review requests and verification (docs/55, task M-8).
              { path: "reviews", ...lazyScreen(() => import("../features/reviews/ReviewsPage"), "ReviewsPage") },
              {
                path: "verification",
                ...lazyScreen(() => import("../features/reviews/VerificationPage"), "VerificationPage"),
              },
            ],
          },
        ],
      },
    ],
  },
  {
    // The operator's marketplace queues (docs/55, tasks M-8 and M-9), signed in with the operator pool in a session of
    // their own (task OPS-1): outside the console's RequireAuth and RequireAccount, since an operator has no customer
    // account, and with an API client that sends the operator's token to /api/v1/platform/* only.
    path: "/operator",
    element: <OperatorRoot />,
    children: [
      { path: "login", ...lazyScreen(() => import("../auth/operator/OperatorLoginPage"), "OperatorLoginPage") },
      // The operator client's exact callback URL (infrastructure/config/<env>.ts, cognitoCallbackUrls.platformAdminWeb).
      { path: "auth/callback", element: <CallbackPage loginPath="/operator/login" /> },
      {
        element: <RequireAuth loginPath="/operator/login" noteExpiry />,
        children: [
          {
            ...lazyScreen(() => import("../features/operator/OperatorLayout"), "OperatorLayout"),
            children: [
              { index: true, ...lazyScreen(() => import("../features/operator/OperatorHomePage"), "OperatorHomePage") },
              {
                path: "verifications",
                ...lazyScreen(
                  () => import("../features/operator/OperatorVerificationsPage"),
                  "OperatorVerificationsPage",
                ),
              },
              {
                path: "reviews",
                ...lazyScreen(() => import("../features/operator/OperatorReviewsPage"), "OperatorReviewsPage"),
              },
              // The complaints queue (task TRUST-1).
              {
                path: "complaints",
                ...lazyScreen(() => import("../features/operator/OperatorComplaintsPage"), "OperatorComplaintsPage"),
              },
              // Every business's subscription (docs/53, task M-9).
              {
                path: "subscriptions",
                ...lazyScreen(
                  () => import("../features/operator/OperatorSubscriptionsPage"),
                  "OperatorSubscriptionsPage",
                ),
              },
              // The operator's second factor and the access log (SEC-3).
              {
                path: "access-log",
                ...lazyScreen(() => import("../features/operator/OperatorAccessLogPage"), "OperatorAccessLogPage"),
              },
              {
                path: "security",
                ...lazyScreen(() => import("../features/operator/OperatorSecurityPage"), "OperatorSecurityPage"),
              },
            ],
          },
        ],
      },
    ],
  },
  { path: "/login", ...lazyScreen(() => import("../auth/LoginPage"), "LoginPage") },
  // The accessibility statement (IS 5568, task A11Y-1): public, linked from the footer of every page.
  {
    path: "/accessibility",
    ...lazyScreen(() => import("../features/accessibility/AccessibilityStatementPage"), "AccessibilityStatementPage"),
  },
  // The terms of use and the privacy policy (task LEGAL-1): one Hebrew text for both apps; hidden unless the build publishes them.
  { path: "/terms", ...lazyScreen(() => import("../features/legal/LegalPages"), "TermsPage") },
  { path: "/privacy", ...lazyScreen(() => import("../features/legal/LegalPages"), "PrivacyPage") },
  // Cognito's exact callback URL (infrastructure/config/<env>.ts, cognitoCallbackUrls.adminWeb).
  { path: "/auth/callback", element: <CallbackPage /> },
  // Staff and admin invitations open here as <app>/invite#<token> (docs/26 section 5.3). Join links are for
  // clients and open the client app. Public: a visitor who is not signed in signs in or up first.
  { path: "/invite", ...lazyScreen(() => import("../features/invitations/InvitePage"), "InvitePage") },
  // The fake payment provider's hosted page (D-4, task M-9): no sign-in, like a provider's page; the link is the secret.
  { path: "/pay/fake/:token", ...lazyScreen(() => import("../features/billing/FakeCheckoutPage"), "FakeCheckoutPage") },
  { path: "*", element: <NotFoundPage /> },
];
