# 61 App distribution: Android, iPhone and computers

Status: stage 1 built, stage 2 prepared (2026-12-25). Decision D-6 in `docs/claude-memory/decisions.md`.

ProMarket has two apps, both installable PWAs (ADR-0024):

| App | Code | Installed name | Who |
|---|---|---|---|
| Customers | `apps/client-web` | ProMarket | People looking for a professional |
| Professionals | `apps/admin-web` | ProMarket ניהול | Business owners and their staff |

This document says how people get each app onto a phone or a computer, and how the Google Play and App Store
versions will be added.

## 1. Decision and stages (D-6, owner, 2026-12-25)

| Stage | What | Cost | State |
|---|---|---|---|
| 1 | A download page `/app` in each app: one link that installs on Android, iPhone and computers from the browser | $0 | Built |
| 2 | Google Play: each app wrapped as a Trusted Web Activity (TWA) with Bubblewrap | $25 once (Play developer account) | Prepared in the repo; published after D-1 and E-1 |
| 3 | App Store: a native shell (Capacitor) with native push, share and camera | $99 a year (Apple Developer Program) + macOS builds | Deferred until revenue (P-5) |

Why the App Store waits:

- **Cost.** The Apple Developer Program is $99 every year, a recurring cost that P-5 does not allow before 20 paying
  businesses. Google Play is $25 once.
- **Review.** App Store guideline 4.2 (minimum functionality) rejects apps that are mostly a website in a frame. A
  version that passes needs native features (push through APNs, share sheet, camera), which is real work and
  repeated review rounds. Google Play accepts a TWA as it is.
- **Builds.** An iPhone app is built and signed on macOS: a Mac, or paid macOS CI minutes once the repository is
  private again.
- **iPhones are not left out.** Since iOS 16.4 a PWA added to the Home Screen opens full screen with its own icon and
  receives web push (`apps/client-web/public/sw.js`, docs/30 section 4.3). The download page walks the person through
  it. What is missing is only being found by searching the App Store.

Revisit stage 3 when any of these is true: revenue covers the yearly fee, iPhone visitors ask for the App Store, or
a feature needs an iOS API the web does not offer.

## 2. The download page, `/app` (stage 1)

`apps/client-web/src/features/download/` and `apps/admin-web/src/features/download/` hold the same page with each
app's words (`CustomerDownloadPage.tsx`, `BusinessDownloadPage.tsx`); keep the two `DownloadPage.tsx` in step. The
page is public in both apps, so a link sent to a new phone works before signing in.

The page starts on the steps for the device it is opened on (`device.ts`) and has a switch (אנדרואיד, אייפון, מחשב)
for helping someone with another device:

| Device | What it shows |
|---|---|
| Android | Google Play, once `VITE_PLAY_STORE_URL` is set; the browser's install prompt (`beforeinstallprompt`) as "התקנה בחינם"; the Chrome menu steps when the browser has not offered a prompt |
| iPhone | Three Home Screen steps; the first step names the share button's place in Safari (bottom) or Chrome (top); a note that push needs iOS 16.4 and opening from the icon, and that the app is not in the App Store yet |
| Computer | The browser's install prompt in Chrome or Edge, or where its install button is; a QR code of `<origin>/app` to scan with the phone |
| Inside Instagram, Facebook or TikTok | First out to the real browser: an `intent://` link to Chrome on Android, words on an iPhone (`app/inAppBrowser.ts`) |
| Already installed | "האפליקציה כבר מותקנת" and a button to the home screen |

Where people find the link:

- Every page's footer in a browser ("הורדת האפליקציה"; hidden inside the installed app).
- The customer's account (`/me`, the install row) and the console's settings keep their one-tap install.
- Each page links to the other app's `/app`: the customer app with `VITE_BUSINESS_URL`, the console with
  `VITE_CLIENT_URL`.
- Marketing: share `<customer origin>/app` and `<console origin>/app` (WhatsApp, flyers as a QR code, the
  professional's onboarding messages).

Routing: `/app` and `/accessibility` are reserved first segments (never a trade) in
`src/features/directory/directory.ts` and in the SEO worker (`public/_worker.js`), and `public/_routes.json` serves
them, and `/.well-known/*`, without the worker.

## 3. iPhone

Stage 1 is the iPhone path until stage 3. Nothing else to build: the manifests, the apple-touch-icon, standalone
display and web push are in place. When stage 3 starts, write its LLD here: Capacitor around the same build, APNs
through the existing push sender, a native share and camera bridge, Sign in with Apple only if a third-party sign-in
is offered in the app (guideline 4.8), and an App Store privacy label from `docs/legal/data-inventory.md`.

## 4. Google Play (stage 2)

### 4.1 What is in the repository

| Path | What |
|---|---|
| `mobile/android/customer/twa-manifest.json`, `mobile/android/business/twa-manifest.json` | Bubblewrap's project files: package id, host, name, colours, icons, notification delegation, signing key alias |
| `mobile/android/*/listing/he-IL/` | The Hebrew store listing: `title.txt` (30 characters at most), `short_description.txt` (80), `full_description.txt` (4000) |
| `apps/client-web/public/.well-known/assetlinks.json`, `apps/admin-web/public/.well-known/assetlinks.json` | Digital Asset Links: `[]` until the signing keys exist; `src/app/assetlinks.test.ts` checks that every statement names the manifest's package and fingerprints |
| `.github/workflows/android-build.yml` | Manual build: signs an Android App Bundle (`.aab`) with the upload key from the secrets and keeps it as the run's artifact |

Placeholders to settle before the first upload, because a published package id never changes:

- **Package ids** `il.promarket.app` and `il.promarket.business`: change them to the reversed D-1 domain if it is
  not `promarket.co.il`.
- **Hosts** are the development Pages hosts (`promarket-members.pages.dev`, `promarket-studio-console.pages.dev`):
  set the production hosts (D-1), in `host`, `iconUrl`, `maskableIconUrl`, `webManifestUrl`, `fullScopeUrl` and the
  shortcut's icon.

### 4.2 Before it can be published

1. D-1: the domain, and E-1: both apps live on it over HTTPS.
2. A Google Play developer account ($25 once, the owner's approval). Prefer an organization account if ProMarket
   has a company: it needs a D-U-N-S number (free) but skips the personal account's rule that a new app runs a closed
   test with at least 12 testers for 14 days before it may go to production.
3. A public privacy policy URL (Play requires one): publish `docs/legal/privacy-policy.he.md` as a page of the
   customer app (open item).

### 4.3 First release, step by step (a person, with Claude's help)

1. Make one upload key per app and keep it outside the repository (in a password manager):
   `keytool -genkeypair -v -keystore upload-key.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000`
2. Store it in the repository's Actions secrets (a person, never Claude): `ANDROID_UPLOAD_KEYSTORE_BASE64`
   (`base64 -w0 upload-key.jks`), `ANDROID_UPLOAD_KEYSTORE_PASSWORD`, `ANDROID_UPLOAD_KEY_PASSWORD`. The two apps can
   share one upload key; for two keys, add per-app secrets and a line in the workflow.
3. Settle the package ids and hosts (4.1) in a PR.
4. Run **android-build** (Actions, Run workflow) with the app, version code 1 and version name 1.0.0. Download the
   `.aab` from the run.
5. In the Play Console: create the app (Hebrew default language, free, app), keep **Play App Signing** on, and
   upload the `.aab` to the **Internal testing** track.
6. Copy the SHA-256 fingerprints of the **app signing key** (Play Console, Test and release, App integrity) and of
   the upload key into `fingerprints` of the app's `twa-manifest.json`, and write the matching statement in
   `public/.well-known/assetlinks.json`:
   `[{"relation":["delegate_permission/common.handle_all_urls"],"target":{"namespace":"android_app","package_name":"<package id>","sha256_cert_fingerprints":["<app signing>","<upload>"]}}]`.
   Deploy the site and check `https://<host>/.well-known/assetlinks.json` returns it as `application/json`.
   Without it the app opens with a browser address bar on top.
7. Listing: the texts in `mobile/android/<app>/listing/he-IL/`, the 512 px icon (`public/icons/icon-512.png`), a
   1024 x 500 feature graphic, phone screenshots (at least two; `public/screenshots/` has the first), category
   (customers: Lifestyle or House & Home; professionals: Business), contact email, the privacy policy URL.
8. App content: Data safety from `docs/legal/data-inventory.md` (name, phone, email, messages, photos; encrypted in
   transit; account deletion is `DELETE /me`, and Play also asks for a web page that explains it), content rating questionnaire, target audience 18 and over, no ads.
9. Closed testing if the account requires it (4.2), then Production.
10. Set `VITE_PLAY_STORE_URL` to the listing (`https://play.google.com/store/apps/details?id=<package id>`) in the
    app's build environment and deploy: the download page then leads Android with Google Play.

### 4.4 Updates

The TWA shows the live site, so every web change reaches Play users without a new bundle. Build a new bundle (step 4
with a higher version code) only when the package's own parts change: name, icons, colours, shortcuts, host, or
Play's yearly target API level requirement (run `bubblewrap update` with a current Bubblewrap version first, by
raising `BUBBLEWRAP_VERSION` in the workflow).

## 5. Costs

| Item | Cost | When |
|---|---|---|
| Download page, PWA install, web push | $0 | Now |
| Google Play developer account | $25 once | Stage 2, owner's approval |
| Android builds | $0 (GitHub-hosted runner; a public repository's minutes are free, a private one uses the included minutes) | Stage 2 |
| Apple Developer Program | $99 a year | Stage 3, after revenue |
| macOS builds | A Mac, or macOS runner minutes (billed at a higher rate on a private repository) | Stage 3 |

## 6. Open

- Production hosts and package ids (D-1).
- The privacy policy as a public page (needed by Play).
- Feature graphic and more screenshots for the listings.
- A local QA pass of `/app` at 360 px and 1280 px on a real Android phone and iPhone once a deployed environment
  exists (the install prompt and the Home Screen do not exist in headless Chrome).
