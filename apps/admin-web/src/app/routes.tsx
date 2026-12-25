import { Navigate, type RouteObject } from "react-router";
import { RequireAccount } from "../account/RequireAccount";
import { CallbackPage } from "../auth/CallbackPage";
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
        // The operator's marketplace queues (docs/55, task M-8); the platform routes decide who may use them.
        // Outside RequireAccount: an operator signs in with the operator pool and has no customer account.
        path: "/operator",
        ...lazyScreen(() => import("../features/operator/OperatorLayout"), "OperatorLayout"),
        children: [
          { index: true, element: <Navigate to="/operator/queue" replace /> },
          // Everything waiting for a human, the operator's landing tab (task OPS-2).
          { path: "queue", ...lazyScreen(() => import("../features/operator/OperatorQueuePage"), "OperatorQueuePage") },
          {
            path: "verifications",
            ...lazyScreen(() => import("../features/operator/OperatorVerificationsPage"), "OperatorVerificationsPage"),
          },
          {
            path: "reviews",
            ...lazyScreen(() => import("../features/operator/OperatorReviewsPage"), "OperatorReviewsPage"),
          },
          // Every business's subscription (docs/53, task M-9).
          {
            path: "subscriptions",
            ...lazyScreen(() => import("../features/operator/OperatorSubscriptionsPage"), "OperatorSubscriptionsPage"),
          },
          // Professionals' and customers' feature ideas (migration 0160).
          { path: "ideas", ...lazyScreen(() => import("../features/operator/OperatorIdeasPage"), "OperatorIdeasPage") },
        ],
      },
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
              // Ideas for ProMarket and the team's answers (migration 0160); the account's, not the business's.
              { path: "ideas", ...lazyScreen(() => import("../features/ideas/IdeasPage"), "IdeasPage") },
              {
                path: "settings/templates/:kind",
                ...lazyScreen(() => import("../features/settings/TemplatePage"), "TemplatePage"),
              },
              { path: "audit", ...lazyScreen(() => import("../features/audit/AuditPage"), "AuditPage") },
              // The business's subscription (docs/53, task M-9).
              { path: "billing", ...lazyScreen(() => import("../features/billing/BillingPage"), "BillingPage") },
              // Inviting professionals and the free months it earns (GROW-2).
              {
                path: "referrals",
                ...lazyScreen(() => import("../features/referrals/ReferralsPage"), "ReferralsPage"),
              },
              // What the platform tells the business by itself (docs/60).
              { path: "notices", ...lazyScreen(() => import("../features/notices/NoticesPage"), "NoticesPage") },
              // The monthly report (GROW-1).
              { path: "report", ...lazyScreen(() => import("../features/report/ReportPage"), "ReportPage") },
              // Reviews, review requests and verification (docs/55, task M-8).
              { path: "reviews", ...lazyScreen(() => import("../features/reviews/ReviewsPage"), "ReviewsPage") },
              // The page's link, QR code, WhatsApp text and badge for the professional's own marketing (task OPS-2).
              { path: "share", ...lazyScreen(() => import("../features/share/ShareKitPage"), "ShareKitPage") },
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
  { path: "/login", ...lazyScreen(() => import("../auth/LoginPage"), "LoginPage") },
  // The accessibility statement (IS 5568, task A11Y-1): public, linked from the footer of every page.
  {
    path: "/accessibility",
    ...lazyScreen(() => import("../features/accessibility/AccessibilityStatementPage"), "AccessibilityStatementPage"),
  },
  // Cognito's exact callback URL (infrastructure/config/<env>.ts, cognitoCallbackUrls.adminWeb).
  { path: "/auth/callback", element: <CallbackPage /> },
  // Staff and admin invitations open here as <app>/invite#<token> (docs/26 section 5.3). Join links are for
  // clients and open the client app. Public: a visitor who is not signed in signs in or up first.
  { path: "/invite", ...lazyScreen(() => import("../features/invitations/InvitePage"), "InvitePage") },
  // The fake payment provider's hosted page (D-4, task M-9): no sign-in, like a provider's page; the link is the secret.
  { path: "/pay/fake/:token", ...lazyScreen(() => import("../features/billing/FakeCheckoutPage"), "FakeCheckoutPage") },
  { path: "*", element: <NotFoundPage /> },
];
