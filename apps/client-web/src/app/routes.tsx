import type { RouteObject } from "react-router";
import { RequireAccount } from "../account/RequireAccount";
import { CallbackPage } from "../auth/CallbackPage";
import { RequireAuth } from "../auth/RequireAuth";
import { DirectoryFrame } from "../features/directory/DirectoryFrame";
import { MemberLayout } from "../features/member/MemberLayout";
import { lazyScreen } from "./lazyScreen";
import { memberScreens } from "./memberScreens";
import { KeepQueryRedirect, StudioLinkRedirect } from "./KeepQueryRedirect";
import { NotFoundPage } from "./NotFoundPage";

// Every screen is its own chunk (board #511, S-3); the frame, the guards and the sign-in callback stay in the entry.
export const routes: RouteObject[] = [
  {
    element: <RequireAuth />,
    children: [
      {
        // POST /api/v1/session first: it creates the account on the first sign-in (docs/26 section 2.3).
        element: <RequireAccount />,
        children: [
          {
            // The customer screens: the signed-in home with the search (M-3), the inbox and the account with its
            // notification preferences (docs/30). A visitor's `/` is the search, from <RequireAuth>.
            element: <MemberLayout />,
            children: [
              { path: "/", ...lazyScreen(memberScreens.home, "HomeScreen") },
              { path: "/inbox", ...lazyScreen(memberScreens.inbox, "InboxScreen") },
              // docs/51 section 3.1: the account is `/me`.
              { path: "/me", ...lazyScreen(memberScreens.profile, "ProfileScreen") },
              // "My inquiries" and the chat with one business (docs/51 section 3.1, task M-5).
              { path: "/me/inquiries", ...lazyScreen(memberScreens.inquiries, "MyInquiriesScreen") },
              {
                path: "/me/inquiries/:inquiryId",
                ...lazyScreen(() => import("../features/inquiries/InquiryChatScreen"), "InquiryChatScreen"),
              },
              // A report about a job (task TRUST-1, docs/55 section 9).
              {
                path: "/me/inquiries/:inquiryId/report",
                ...lazyScreen(() => import("../features/complaints/ReportProblemPage"), "ReportProblemPage"),
              },
              // The businesses the customer saved (task FAV-1).
              {
                path: "/me/favorites",
                ...lazyScreen(() => import("../features/favorites/FavoritesScreen"), "FavoritesScreen"),
              },
              {
                path: "/me/notifications",
                ...lazyScreen(() => import("../features/member/NotificationsScreen"), "NotificationsScreen"),
              },
            ],
          },
        ],
      },
    ],
  },
  // Tempo's studio app paths go to the business page (docs/57 SR-7); the Pages worker sends 301 for them first.
  { path: "/s/:slug", element: <StudioLinkRedirect /> },
  { path: "/s/:slug/*", element: <StudioLinkRedirect /> },
  // Tempo's paths, kept for links already sent (notification texts still carry `/profile/notifications`) (C-4).
  { path: "/profile", element: <KeepQueryRedirect to="/me" /> },
  { path: "/profile/notifications", element: <KeepQueryRedirect to="/me/notifications" /> },
  { path: "/login", ...lazyScreen(() => import("../auth/LoginPage"), "LoginPage") },
  // The accessibility statement (IS 5568, task A11Y-1): public, linked from the footer of every page.
  {
    path: "/accessibility",
    ...lazyScreen(() => import("../features/accessibility/AccessibilityStatementPage"), "AccessibilityStatementPage"),
  },
  // The terms of use and the privacy policy (task LEGAL-1): one Hebrew text for both apps; hidden unless the build publishes them.
  { path: "/terms", ...lazyScreen(() => import("../features/legal/LegalPages"), "TermsPage") },
  { path: "/privacy", ...lazyScreen(() => import("../features/legal/LegalPages"), "PrivacyPage") },
  // How it works for a customer (task LEGAL-1): who sees the phone, who may review, disputes, the data.
  { path: "/how-it-works", ...lazyScreen(() => import("../features/rules/HowItWorksPage"), "HowItWorksPage") },
  // The professionals' landing page (MKT-1, docs/61 section 3): public; its button opens the console's sign-up.
  { path: "/pros", ...lazyScreen(() => import("../features/pros/ProsPage"), "ProsPage") },
  // Cognito's exact callback URL (infrastructure/config/<env>.ts, cognitoCallbackUrls.clientWeb).
  { path: "/auth/callback", element: <CallbackPage /> },
  // Links are <app>/invite#<token> and <app>/join#<code> (docs/26 section 5.3). Public: a visitor who is not
  // signed in is asked to sign in or sign up first, and the link's secret waits in sessionStorage.
  { path: "/invite", ...lazyScreen(() => import("../features/invitations/InvitePage"), "InvitePage") },
  { path: "/join", ...lazyScreen(() => import("../features/join/JoinPage"), "JoinPage") },
  {
    // Under the directory's top bar (home and sign-in).
    element: <DirectoryFrame />,
    children: [
      // A business's public page (docs/51 section 3, task M-2): open to anyone, a published page only.
      { path: "/p/:slug", ...lazyScreen(() => import("../features/business/BusinessPage"), "BusinessPage") },
      // Contacting it (task M-5): anyone fills the form; signing in is asked for only on send (docs/51 journey 2.1).
      { path: "/p/:slug/contact", ...lazyScreen(() => import("../features/inquiries/ContactPage"), "ContactPage") },
      // A review link, <app>/r#<token> (docs/55 section 3, task M-8): public; writing asks to sign in first, and the token
      // waits in sessionStorage.
      { path: "/r", ...lazyScreen(() => import("../features/reviews/ReviewLinkPage"), "ReviewLinkPage") },
      // Downloading the app (docs/61 section 2): one link for every phone and computer, open to anyone.
      {
        path: "/app",
        ...lazyScreen(() => import("../features/download/CustomerDownloadPage"), "CustomerDownloadPage"),
      },
    ],
  },
  // The directory (docs/51 section 3.1, task M-3), open to anyone: a search without a trade, a trade's landing list
  // and the trade and city list. Static paths above (`/login`, `/inbox`, `/p/...`) rank before these.
  { path: "/search", ...lazyScreen(() => import("../features/directory/ResultsPage"), "ResultsPage") },
  { path: "/:trade", ...lazyScreen(() => import("../features/directory/ResultsPage"), "ResultsPage") },
  { path: "/:trade/:city", ...lazyScreen(() => import("../features/directory/ResultsPage"), "ResultsPage") },
  { path: "*", element: <NotFoundPage /> },
];
