# SpendWise code map

Use this page when you know what you want to change but not where the code lives.

| Area                         | Primary folder                                                    | Start here                                               |
| ---------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------- |
| Web app                      | [`src/`](../src/README.md)                                        | `src/App.jsx` and `src/pages/`                           |
| iOS app                      | [`mobile/src/platform/ios/`](../mobile/src/platform/ios/)         | `mobile/src/App.js` and iOS platform implementations     |
| Android app                  | [`mobile/src/platform/android/`](../mobile/src/platform/android/) | `mobile/src/App.js` and Android platform implementations |
| Shared mobile features       | [`mobile/src/features/`](../mobile/src/features/)                 | Feature folder matching the screen                       |
| Cross-platform finance rules | [`shared/`](../shared/README.md)                                  | Domain module and matching `__tests__` file              |
| Database and Edge Functions  | [`supabase/`](../supabase/README.md)                              | `migrations/`, `functions/`, or `manual/`                |
| Prediction API               | [`ml/`](../ml/README.md)                                          | `app.py` for HTTP and `forecasting.py` for models        |
| Setup and release notes      | [`docs/`](./)                                                     | `features/` and `testing/`                               |

## Common changes

| Change                                                      | Files to inspect                                                                                                  |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Web route or page                                           | `src/App.jsx`, then `src/pages/auth`, `public`, or `workspace`                                                    |
| Web data request                                            | `src/services/`                                                                                                   |
| Shared web UI                                               | `src/components/`                                                                                                 |
| Mobile screen behavior                                      | `mobile/src/features/` or `mobile/src/screens/`                                                                   |
| iOS navigation or native presentation                       | `mobile/src/platform/ios/`, `mobile/src/navigation/FloatingTabBar.js`, `mobile/src/components/ui/GlassSurface.js` |
| Android navigation, pickers, safe areas, or Material colors | `mobile/src/platform/android/`                                                                                    |
| Mobile Supabase request                                     | `mobile/src/services/`                                                                                            |
| Receipt extraction                                          | `supabase/functions/extract-expenses/` and the platform expense feature                                           |
| Budget prediction                                           | `shared/predictiveBudgeting.js`, `ml/forecasting.py`, and platform prediction clients                             |
| Database schema                                             | `supabase/migrations/`                                                                                            |

Platform-neutral business rules belong in `shared/`. UI and native behavior belong in the platform app that renders them. Keep provider secrets inside Supabase Function secrets or server environments; browser and mobile code may contain only public client configuration.
