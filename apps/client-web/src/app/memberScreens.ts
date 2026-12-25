// The member screens' chunks (board #511, S-3), in one place so the routes load them and the frame can load the tabs'
// ahead (board #530, O2) without importing the routes.
export const memberScreens = {
  home: () => import("../features/member/HomeScreen"),
  inbox: () => import("../features/member/InboxScreen"),
  profile: () => import("../features/member/ProfileScreen"),
  inquiries: () => import("../features/inquiries/MyInquiriesScreen"),
};
