import type { RouteObject } from "react-router";
import { RequireAccount } from "../account/RequireAccount";
import { CallbackPage } from "../auth/CallbackPage";
import { RequireAuth } from "../auth/RequireAuth";
import { MemberLayout } from "../features/member/MemberLayout";
import { lazyScreen } from "./lazyScreen";
import { memberScreens } from "./memberScreens";
import { KeepQueryRedirect } from "./KeepQueryRedirect";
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
            // The customer screens: a placeholder home until docs/51's search lands, the inbox and the profile with
            // its notification preferences (docs/30).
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
  // A business's own app is `/s/<slug>/`: its public page is `/` for a visitor, from <RequireAuth> (docs/37).
  // Tempo's paths, kept for links already sent (notification texts still carry `/profile/notifications`) (C-4).
  { path: "/profile", element: <KeepQueryRedirect to="/me" /> },
  { path: "/profile/notifications", element: <KeepQueryRedirect to="/me/notifications" /> },
  { path: "/login", ...lazyScreen(() => import("../auth/LoginPage"), "LoginPage") },
  // Cognito's exact callback URL (infrastructure/config/<env>.ts, cognitoCallbackUrls.clientWeb).
  { path: "/auth/callback", element: <CallbackPage /> },
  // Links are <app>/invite#<token> and <app>/join#<code> (docs/26 section 5.3). Public: a visitor who is not
  // signed in is asked to sign in or sign up first, and the link's secret waits in sessionStorage.
  { path: "/invite", ...lazyScreen(() => import("../features/invitations/InvitePage"), "InvitePage") },
  { path: "/join", ...lazyScreen(() => import("../features/join/JoinPage"), "JoinPage") },
  // A business's public page (docs/51 section 3, task M-2): open to anyone, a published page only.
  { path: "/p/:slug", ...lazyScreen(() => import("../features/business/BusinessPage"), "BusinessPage") },
  // Contacting it (task M-5): anyone fills the form; signing in is asked for only on send (docs/51 journey 2.1).
  { path: "/p/:slug/contact", ...lazyScreen(() => import("../features/inquiries/ContactPage"), "ContactPage") },
  { path: "*", element: <NotFoundPage /> },
];
