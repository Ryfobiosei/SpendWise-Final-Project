# Mobile source

`mobile/src/App.js` is the composition root. It connects authentication, navigation, data refresh, and workspace pages. Supporting code is grouped by responsibility:

- `features/`: product features such as expenses, analytics, money planning, and settings.
- `screens/`: full-screen account and onboarding flows.
- `components/`: reusable startup and UI components.
- `navigation/`: shared navigation mechanics and platform entry adapters.
- `platform/ios/`: iOS implementations.
- `platform/android/`: Android implementations and Material colors.
- `services/`: Supabase, offline queue, reminders, and prediction clients.
- `config/`: navigation labels and other static application configuration.
- `lib/`: formatting, fonts, and low-level helpers.
- `theme/`: shared app palettes.

Metro selects `*.ios.js` or `*.android.js` adapters automatically. The unsuffixed file is the web or generic fallback. See [`platform/README.md`](platform/README.md) before adding platform-specific behavior.
