import { lazyNamed } from "../../app/lazyScreen";

/** The visitor's search home, loaded only when a visitor who is not signed in opens `/` (task M-3). */
export const SearchHome = lazyNamed(() => import("./SearchHome"), "SearchHome");
