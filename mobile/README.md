# SpendWise Mobile

Native Expo client for SpendWise. The Vite web app remains in the repository root.

Sora headings and balances pair with DM Sans body text. Both variable fonts are
bundled locally from `../shared/fonts` and loaded with `expo-font` before the
workspace appears. The same font files are used by the web app.

Android uses a separate Material 3 presentation: opaque tonal surfaces, labeled
bottom navigation, ripple feedback, 48dp action targets, and native Material date
and time dialogs. iOS retains its Liquid Glass presentation. Platform-specific
components resolve through Metro's `.android.js` convention. The
`withAndroidMaterial` config plugin preserves the native theme and shared-source
release cache inputs when Expo regenerates Android. Rebuild the native app after
installing dependencies; the pickers and safe-area provider require a new binary.

## Start on a device

The Expo SDK version in this project's `package.json` must match the SDK included in Expo Go on your device. Use a compatible development build if the installed Expo Go version or native modules do not match this project.

1. Install Node.js and Expo Go on your phone.
2. From this folder, run `npm install`, then `npm run start`.
3. Scan the Expo QR code with Expo Go (Android) or the Camera app (iPhone).

Copy `mobile/.env.example` to `mobile/.env.local` and fill in your project's public Supabase URL and publishable key. Restart Expo after changing them. Never put a Supabase secret or service-role key in this file.

## Account creation and welcome email

Account confirmation follows the email provider settings in the configured Supabase project. Configure and verify the app's sign-in, confirmation and recovery links for the target environment. A welcome email is a notification, not proof of email ownership.

The welcome email is sent through the `send-welcome-email` Edge Function and Resend, not through Supabase's two-email-per-hour built-in sender. Set it up once:

1. In the Supabase SQL Editor, run [`../supabase/manual/manual_apply_welcome_email.sql`](../supabase/manual/manual_apply_welcome_email.sql).
2. Create a Resend account, verify a sending domain, and choose a sender address on that domain.
3. In **Supabase → Edge Functions → Secrets**, add `RESEND_API_KEY` and `WELCOME_EMAIL_FROM` (for example, `SpendWise <hello@yourdomain.com>`).
4. From the repository root, link the CLI to the Supabase project if needed with `npx supabase link --project-ref YOUR_PROJECT_REF`, then deploy with `npx supabase functions deploy send-welcome-email`.

The function checks the caller's signed-in Supabase user and records each account's welcome email so repeated calls cannot resend it. If the function or Resend is not configured, account creation still succeeds and the app reports that the welcome email could not be sent.

## Build installable apps

### Home Screen icons

iOS 18 and later use `assets/icon-light.png` for the light Home Screen appearance
and the original deep-green `assets/icon.png` for the dark appearance. In the
iPhone Home Screen's **Edit → Customize** menu, choose **Auto** (or **Automatic**)
to switch icons with the phone's appearance. Choosing Light or Dark there keeps
that icon appearance fixed. SpendWise's in-app theme setting controls the app's
screens separately.

Android 13 and later use `assets/android-icon-monochrome.png` when the launcher
supports **Themed icons** and the user enables them. The launcher applies the
system's light/dark theme and wallpaper colors; other launchers keep the
standard adaptive icon.

After changing icon assets or their `app.json` entries, run
`npx expo prebuild --no-install --no-clean`, then rebuild and reinstall the native
app (`npm run ios:standalone -- --device` for an iPhone). Reloading JavaScript or
opening Expo Go does not update an installed app's Home Screen icon.

### Launch screen

SpendWise opens on a deep green background with the existing wallet logo. A
matching React screen adds the SpendWise wordmark while local fonts and the
saved sign-in session initialize, then fades into the login screen or dashboard
after its first layout. Reduce Motion skips the fade. There is no timed delay.

`expo-splash-screen` and its plugin in `app.json` configure the native launch
screen. Regenerate the native projects with `npx expo prebuild --no-install` and
rebuild the installed app (`npm run ios` or `npm run android`) after adding the
package or changing its native settings. Expo Go and older development
builds can show the React screen, but the complete native launch appearance must
be checked in a release build.

### Liquid Glass navigation

The floating tab dock and rounded toolbar controls use native Liquid Glass on supported iOS builds. All five tab icons stay visible in a fixed row. Press and slide across the dock to move the glass selector between icons, then release to switch pages. The selector follows the finger directly with no trailing spring during a drag, lifts while held, and stretches and softly settles onto the nearest tab on release. Reflections move with the glass, nearby icons lift subtly, and the capsule responds to presses. Tapping an icon also switches tabs without restarting its spring when the page changes. Scrolling down gently compacts the glass dock by 16%; scrolling upward restores its normal size. Foreground icons remain at their native rendering size above the glass, and their positions move inward without scaling or blurring their artwork. Direction thresholds and overscroll clamping prevent jitter, and changing pages restores the full dock. Drag coordinates account for its rendered scale. Reduce Motion disables decorative spring and lens deformation animations. Lightweight glass cards carry the appearance through each page, and navigation, actions, and category icons share a rounded icon set. The app checks installed native view registrations before rendering glass or blur. Other builds use translucent surfaces, while the system's Reduce Transparency preference switches glass surfaces to opaque, readable fills. The web preview follows `prefers-reduced-transparency` when available.

The icon component checks that the installed app includes every SVG view it needs before loading the native renderer. Older development builds use transparent image assets generated from the same icon paths, preserving the icon shapes and theme colors without requiring a rebuild just to open the app.

After adding or updating `expo-glass-effect`, `expo-blur`, or `react-native-svg`, rebuild the native development app to enable those native components; reloading JavaScript alone cannot install native views. For a local iOS development build, run `npm run ios` from this folder. Existing navigation and account data do not need to be reset.

### Build settings

The shared SpendWise scheme uses **Release** for Xcode's Run action. This embeds
the JavaScript and assets in the installed app, so opening SpendWise on an iPhone
does not depend on the Mac's development server or local network. The local
`withStandaloneIosRun` config plugin preserves this setting during prebuild.
For a standalone install from the command line, use
`npm run ios:standalone -- --device`. `npm run ios` continues to use Debug with
Metro for development and Fast Refresh.

Because the local `.env.local` file is ignored and is not uploaded to remote build servers, add `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to the **preview** (and later **production**) environment in your Expo project's Environment Variables settings. These are public client settings; do not add a Supabase secret or service-role key.

Install EAS CLI and sign in to an Expo account, then from this folder run:

```powershell
npx eas-cli build --platform android --profile preview
```

Use `--platform ios` for iOS or `--profile production` for store builds. The first EAS build asks to connect this app to an Expo project. Store submission still requires the relevant Apple or Google developer account and signing setup.

The generated Android build configuration never signs a release artifact with the
Android debug certificate. EAS production builds use the credentials configured in your
Expo account. If you explicitly need a locally signed Android release, store
these four values in your ignored user Gradle properties file (not in Git):
`SPENDWISE_RELEASE_STORE_FILE`, `SPENDWISE_RELEASE_STORE_PASSWORD`,
`SPENDWISE_RELEASE_KEY_ALIAS`, and `SPENDWISE_RELEASE_KEY_PASSWORD`.

iOS uses `com.ryfobiosei.spendwise` with the existing Apple development team
`69A5XB665V`. Both settings are saved in `app.json` so regenerating the native
project preserves iPhone signing. Open `ios/SpendWise.xcworkspace` in Xcode.
iOS uses `com.ryfobiosei.spendwise`; Android uses `com.spendwise.app`.
Keep each identifier unchanged after publishing—changing either creates a
separate store listing and prevents existing users from receiving updates.
