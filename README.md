# Pokerly

**Play the game. Track the money.**

Pokerly is a poker session and money tracker built with React, TypeScript, Tailwind CSS, Vite, Dexie (IndexedDB) and Capacitor. The same web bundle runs as:

- the **website / PWA** (desktop and mobile browsers), and
- the **Android app** and **iOS app** packaged with Capacitor.

All poker logic (betting engine, pots/side pots, hand history, undo, settlement, PDF export) is shared. Nothing in the mobile apps points at a remote website or localhost: the production build in `dist/` is bundled inside each app. There is no upper limit on the number of players (2 or more can start a hand), and more players can join an active session from the Players tab before the next hand.

## Architecture and data

- **Frontend:** React 19, TypeScript, React Router, Tailwind CSS, Zustand.
- **Storage:** Dexie over IndexedDB (sessions, players, transactions, hands, payments). Every bet, fold, hand result and settlement is saved locally as it happens. Closing or backgrounding the app does not end the active session; an unfinished hand is restored on relaunch.
- **Backend / auth:** this codebase has **no Supabase project, login, Google Sign-In, API server or remote database configured**. Pokerly is local-first and works fully offline. There is therefore no cross-device sync at present: the same session is not automatically shared between two devices. If you add a backend later, keep secrets (service-role keys, signing secrets) out of the app; only public client keys belong in the bundle, and add sync with conflict handling instead of overwriting newer data.
- **PDF export:** web downloads `pokerly-settlement.pdf`; Android/iOS write it to the app cache and open the system share sheet (save to Files, send, print).
- **PWA:** manifest, icons and service worker are generated on `npm run build`. The service worker is registered only on the web; it is disabled inside the native apps so a stale cache can never hide a new app bundle.

## Project layout

```
src/                  web app (shared by website, Android, iOS)
scripts/generate-assets.mjs   generates icons/splash source images
assets/               icon & splash source artwork
public/               PWA icons, favicon, apple-touch-icon
android/              Capacitor Android Studio project
ios/                  Capacitor iOS Xcode project (CocoaPods)
builds/               generated APKs (debug + signed release)
capacitor.config.json app id, name, splash/status bar/keyboard config
```

App ID / bundle ID: `com.pokersession.manager` · Display name: `Pokerly` · Version: `1.0.0` (Android versionCode 1, iOS build 1).

## Requirements

- Node.js 20+ and npm
- **Android:** JDK 21 and Android SDK (compile/target SDK 37, build-tools 37.0.0, platform-tools), or Android Studio. On this machine the SDK is at `C:/Users/medha/tools/android-sdk` and JDK 21 at `C:/Users/medha/tools/jdk21/jdk-21.0.13.1+2`; `android/local.properties` already points at that SDK (delete/regenerate it on another machine).
- **iOS:** macOS with Xcode 16+ and CocoaPods (`pod install`). iOS builds cannot run on Windows.
- **PWA:** any HTTPS static host for `dist/`.

## Web / PWA

```bash
npm install
npm run dev        # local dev server
npm test           # unit tests (52 tests)
npm run build      # typecheck + production bundle in dist/ + service worker
npm run preview    # serve dist/ locally
```

To publish the PWA, deploy the contents of `dist/` over HTTPS. On Android Chrome use **Install app / Add to Home screen**; on iPhone/iPad open the site in Safari, tap **Share → Add to Home Screen**. The manifest uses `display: standalone`, portrait orientation, matte black theme and generated PNG icons, with `apple-touch-icon.png` for iOS.

## Download App (website → Android APK, iOS web app)

The website has a **Download App** button in three places:

- the desktop header (top navigation),
- the mobile header (top bar on phones), and
- the home page, below **Create New Game**.

It opens a dialog with two sections:

- **Android app** — shows the latest version, file size, a **Download APK** button with a progress bar, and install steps.
- **iPhone and iPad** — shows Safari **Share → Add to Home Screen** steps (the PWA), and states that Pokerly is not on the App Store and iPhones cannot install an APK. If the browser offers a native install prompt (Chrome/Edge/Android), an **Install app** button is shown too.

There is also **Continue using the web version** to close the dialog. The dialog is implemented in `src/components/DownloadDialog.tsx`; the release lookup is in `src/lib/download.ts`.

### Where the APK comes from

1. **GitHub Releases (preferred).** Set the repository once, e.g. in `.env.production`:
   ```
   VITE_GITHUB_REPO=your-name/pokerly
   ```
   or edit `DEFAULT_GITHUB_REPO` in `src/lib/download.ts`. At runtime the dialog asks `https://api.github.com/repos/<owner>/<repo>/releases/latest` for the latest **published** (non-draft, non-prerelease) release and uses its `.apk` asset. The version (`tag_name`) and file size come from GitHub, so a new release appears on the website without redeploying the website. If no release or no `.apk` asset exists yet, the dialog falls back to the APK published with the website (step 2); if that is also missing, it shows a clear "No Android app has been published yet" message instead of a broken button.
2. **Published with the website.** `node scripts/prepare-download.mjs` copies `builds/pokerly-release.apk` to `dist/downloads/pokerly-android.apk` and writes `dist/downloads/latest.json` (version, size, SHA-256). These files are deployed with the site, so the download works out of the box. The APK is copied **after** `npx cap sync android`, so the APK never contains a copy of itself, and the APK is not in the service-worker precache.

Rebuild and publish the APK, then refresh `dist/downloads`:

```bash
npm run build
export JAVA_HOME=/c/Users/medha/tools/jdk21/jdk-21.0.13.1+2
export ANDROID_HOME=/c/Users/medha/tools/android-sdk
export ANDROID_SDK_ROOT=/c/Users/medha/tools/android-sdk
npx cap sync android
cd android && ./gradlew assembleRelease && cd ..
cp android/app/build/outputs/apk/release/app-release.apk builds/pokerly-release.apk
npm run download:prepare
# deploy dist/ again (Freebuff preview/production or any static host)
```

### Publish the APK to GitHub Releases

This workspace is not a git repository and has no GitHub login, so no release was published from here. To publish it once:

```bash
# 1. Create an empty repository on GitHub named pokerly (or any name).
# 2. From the project root:
git init
git add .
# .gitignore must exclude android/keystore.properties, android/app/*.jks, node_modules, dist, builds
git commit -m "Pokerly"
git branch -M main
git remote add origin https://github.com/<owner>/pokerly.git
git push -u origin main

# 3. Publish the APK as a release (GitHub CLI: https://cli.github.com)
gh release create v1.0.0 builds/pokerly-release.apk \
  --repo <owner>/pokerly \
  --title "Pokerly 1.0.0" \
  --notes "Android release of Pokerly."
```

Without the GitHub CLI, open **Releases → Draft a new release** on the repository page, choose tag `v1.0.0`, and attach `builds/pokerly-release.apk`. Set `VITE_GITHUB_REPO=<owner>/pokerly` and rebuild/redeploy the website once so the dialog reads that repository.

### Updating the app in a future release

1. Increase `versionCode` and `versionName` in `android/app/build.gradle` (and `CURRENT_PROJECT_VERSION` / `MARKETING_VERSION` in the iOS project).
2. Run `npm run build`, `npx cap sync android`, then `./gradlew assembleRelease` (signed with the same keystore in `android/keystore.properties`).
3. Copy the APK to `builds/pokerly-release.apk` and run `npm run download:prepare`.
4. Publish a new GitHub release (new tag such as `v1.0.1`) with the APK attached: `gh release create v1.0.1 builds/pokerly-release.apk --title "Pokerly 1.0.1"`. The website picks it up automatically. If you host the APK with the site instead, redeploy `dist/`.

### iOS web app (PWA)

The PWA is configured in `vite.config.ts` with `display: standalone`, matte black theme, spade icons (`icon-192.png`, `icon-512.png`, maskable icon, `apple-touch-icon.png`) and a Workbox service worker that precaches the app shell and falls back to `/index.html` for routes, so Pokerly opens offline from the home screen. `index.html` sets `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style=black-translucent`, `viewport-fit=cover` and the app title. The iOS Capacitor project in `ios/App` remains ready for a future native build on macOS.

### Authentication note

Pokerly has no login or Google authentication today; it is local-first with IndexedDB. The installed Android app bundles the production site files, so there is no localhost URL and no browser redirect. If login or Google sign-in is added later, configure the production redirect URL and native deep link (and keep secrets off the client).

## Android

The project in `android/` is a standard Gradle/Android Studio project (Capacitor 9, `minSdk 26`, `targetSdk 37`). It contains a WebView that loads the bundled web assets from `android/app/src/main/assets/public`, so it does not need Chrome or a server.

### Build and run

```bash
# 1. Install dependencies (first time)
npm install

# 2. Build the production web app
npm run build

# 3. Copy web assets + Capacitor plugins into the Android project
npx cap sync android

# 4. Open in Android Studio (optional)
npx cap open android
#    Then Run ▶ on an emulator or device, or Build > Generate Signed App Bundle / APK
```

Command-line builds (from the project root, Git Bash):

```bash
export JAVA_HOME=/c/Users/medha/tools/jdk21/jdk-21.0.13.1+2
export ANDROID_HOME=/c/Users/medha/tools/android-sdk
export ANDROID_SDK_ROOT=/c/Users/medha/tools/android-sdk

cd android
./gradlew assembleDebug      # debug APK
./gradlew assembleRelease    # signed release APK when keystore.properties exists
./gradlew bundleRelease      # .aab for Google Play
cd ..
```

On Windows `cmd.exe` use `gradlew.bat assembleDebug` (the npm scripts `npm run android:debug`, `npm run android:release`, `npm run android:bundle` wrap this cross-platform). After changing web code, always run `npm run build && npx cap sync android` before rebuilding the APK.

Outputs:

- `android/app/build/outputs/apk/debug/app-debug.apk`
- `android/app/build/outputs/apk/release/app-release.apk`
- `android/app/build/outputs/bundle/release/app-release.aab` (after `bundleRelease`)

Generated artifacts already copied to `builds/`:

- `builds/pokerly-debug.apk` — debug-signed, for testing/sideloading.
- `builds/pokerly-release.apk` — release build signed with the local release key (APK Signature Scheme v2).

Install on a connected device with USB debugging:

```bash
adb install -r builds/pokerly-debug.apk    # or builds/pokerly-release.apk
```

### Release signing

`android/app/build.gradle` reads `android/keystore.properties` if it exists and signs the release build with it. A release keystore has been generated for this project:

- Keystore: `android/app/pokerly-release.jks` (alias `pokerly`, PKCS12, RSA 2048, valid 10,000 days)
- Credentials: `android/keystore.properties`
- Both are listed in `.gitignore` — **do not commit or share them; back them up.** If you lose this keystore you cannot publish updates to the same Play Store listing.

To use your own key instead, generate one and write the properties file:

```bash
keytool -genkeypair -v -keystore android/app/pokerly-release.jks \
  -alias pokerly -keyalg RSA -keysize 2048 -validity 10000 -storetype PKCS12
```

```properties
# android/keystore.properties (relative to android/app)
storeFile=pokerly-release.jks
storePassword=YOUR_STORE_PASSWORD
keyAlias=pokerly
keyPassword=YOUR_KEY_PASSWORD
```

Keep `minifyEnabled false` unless you test R8 output on a device; it keeps the Capacitor JS bridge and plugin classes untouched.

### Android native behavior included

- App name **Pokerly**, adaptive launcher icon (black/emerald spade; foreground, background and round icons for all densities), Android 12+ splash screen API with the foreground icon on matte black, plus legacy splash drawables.
- Edge-to-edge rendering with `SystemBars` in CSS inset mode: `--safe-area-inset-*` padding for status bar, navigation bar and cutouts; dark (light-icon) system bars.
- Splash is held until the saved store has loaded, then fades out; no white flash (dark launch theme).
- Hardware/gesture **Back**: goes up one route (e.g. `/game` → `/dashboard`), or shows the Home screen, and exits only from Home; unsaved UI state is not lost because all actions are persisted.
- Keyboard: native WebView resize (`resize: native`, `resizeOnFullScreen: true`) with a dark keyboard/backdrop; while the keyboard is open the fixed bottom bar hides, extra scroll room is added (including a `visualViewport` fallback for mobile browsers), and the focused field scrolls into view. Inputs use 16px text to prevent focus zoom.
- Network: offline banner when connectivity is lost; all game features keep working locally.
- PDF: saved to cache and shared via the system share sheet through `FileProvider`.
- Lifecycle: active session is flushed to IndexedDB when the app is backgrounded, and restored on launch.
- Orientation: unspecified (follows device); layouts are responsive in portrait and landscape.

## iOS

The Xcode project is in `ios/App` and uses **CocoaPods** (chosen so `cap sync ios` works on Windows; the pod install step runs on macOS). It bundles the same `dist/` web assets, uses the same app id `com.pokersession.manager`, display name **Pokerly**, generated AppIcon and splash, and the same plugins (App, SplashScreen, Keyboard, Network, Filesystem, Share) plus Capacitor's built-in SystemBars.

### Open and run in Xcode (on a Mac)

```bash
# On macOS, from the project root:
npm install
npm run build
npx cap sync ios
cd ios/App
pod install                 # creates App.xcworkspace and installs Capacitor pods
open App.xcworkspace        # always open the .xcworkspace, not the .xcodeproj
```

On Windows (this machine) `npx cap sync ios` already copied assets and updated `Podfile`; it skipped `pod install` because CocoaPods/Xcode are not available. Run `pod install` on the Mac before opening the workspace.

In Xcode:

1. Select the **App** target → **Signing & Capabilities**.
2. Enable **Automatically manage signing** and choose your **Team** (Apple ID personal team for device testing, or Apple Developer Program team for distribution).
3. Confirm **Bundle Identifier**: `com.pokersession.manager`. Change it (here, in `capacitor.config.json`, and in `android/app/build.gradle` `applicationId`) if the ID is already taken on your Apple account; it must match the App ID registered in the Developer portal.
4. Choose an iPhone/iPad **simulator** or connected device and press **Run ▶**. The first device run requires enabling Developer Mode on the iPhone (Settings → Privacy & Security → Developer Mode) and trusting the developer certificate.
5. Safe areas: the WebView uses `viewport-fit=cover` and the app pads for the top notch/Dynamic Island and bottom home indicator; the keyboard resizes the WebView and scrolls the focused field into view. Supported orientations are portrait and both landscape orientations on iPhone, all four on iPad.

### Archive, TestFlight and App Store

1. Increment `CFBundleVersion` (build number) for every upload (currently `1`; `MARKETING_VERSION` is `1.0.0`).
2. Select **Any iOS Device (arm64)** as the run destination.
3. **Product → Archive**. When the Organizer opens, click **Distribute App**.
4. Choose **App Store Connect** → **Upload**. Xcode creates/uses the distribution certificate and provisioning profile.
5. In App Store Connect → TestFlight, complete export compliance (the app declares `ITSAppUsesNonExemptEncryption = false`) and submit the build to internal/external testers. After review, submit the same build to the App Store.
6. For an **Ad Hoc** IPA, register tester device UDIDs in the Developer portal and export with an Ad Hoc profile.

**Important:** iOS does not allow installing an arbitrary IPA like an Android APK. Every IPA must be signed by Apple for the target device or distribution channel, so there is no pre-built IPA in `builds/` (it can only be archived on macOS with an Apple Developer account). Testers install via TestFlight, the App Store, or a properly signed Ad Hoc/Enterprise build. As a no-account alternative, the website can be installed from Safari via **Share → Add to Home Screen** (PWA).

### Authentication and deep links

No authentication provider is implemented in this project, so there are no OAuth redirect URLs or native deep-link schemes to configure yet. If you add Supabase/Google sign-in later: add the provider's URL scheme / Associated Domains to `Info.plist` and `AndroidManifest.xml`, use the native OAuth plugins, return to `com.pokersession.manager://...`, and keep only public keys in the app (never a service-role key).

## Mobile UI

- Deep emerald accents on matte black (`#0B0D0C`), Pokerly spade logo and splash tagline.
- Safe-area aware header/main/fixed bottom navigation with five short tabs (Home, Players, Game, History, Settle); desktop keeps the top navigation.
- Every screen checked at 320, 390 and desktop widths with no horizontal page scrolling or clipped controls.
- Betting screen: hand stage progress bar that fits narrow phones, large 48–52px action buttons (Fold, Check/Call, All-In, Raise/Bet), 48px raise input with numeric keyboard, mobile betting-table cards (with desktop table at `sm+`), per-hand winner buttons ≥44px, double-tap guard while actions save.
- Player management, new game, history and settlement use full-width touch targets, `inputMode="decimal"` number fields and wrapping/truncation for long names.
- Loading: boot screen while IndexedDB loads; splash hidden afterwards. Buttons show busy state (e.g. "Preparing PDF…") and PDF errors are shown inline.

## Regenerating icons and splash

Source artwork is generated by `scripts/generate-assets.mjs` (spade logo, PWA icons, `assets/icon-only.png`, `icon-foreground.png`, `icon-background.png`, `splash.png`, `splash-dark.png`). Then run:

```bash
node scripts/generate-assets.mjs
npx capacitor-assets generate --android
npx capacitor-assets generate --ios
npm run build && npx cap sync
```

## Remaining manual steps

1. **Install and exercise the APKs on a real Android device/emulator.** This machine's SDK has no emulator or connected device, so APK installation, splash/icon rendering, back button, keyboard, share sheet and offline launch were not runtime-tested here (the debug/release APKs were verified with `apksigner` and `aapt`; the web/PWA build was tested in Chromium at mobile widths, including offline reload with the server stopped).
2. **iOS build/signing:** on a Mac run `pod install`, set your Apple Team, test on simulator/device, archive, and distribute via TestFlight/App Store. Nothing iOS-native was compiled or run on this Windows machine.
3. **Android release key:** replace or securely back up `android/app/pokerly-release.jks` + `android/keystore.properties` before publishing; register your Play Console app, upload an `.aab` (`npm run android:bundle`), and keep the same keystore for every update.
4. **App ID (optional):** change `com.pokersession.manager` consistently in `capacitor.config.json`, `android/app/build.gradle`, `android/app/src/main/res/values/strings.xml`, and the iOS project if you need a different ID.
5. **Backend/sync (optional, not currently present):** if multi-device sync or accounts are required, add the backend and conflict-safe sync deliberately; do not place service-role keys in the app. Current behavior is offline local persistence in IndexedDB on each device.
