# Web source

`src/` contains the React web app.

- `App.jsx`: route table and protected workspace boundary.
- `pages/auth/`: sign-in, registration, auth callback, and password reset.
- `pages/public/`: public landing page.
- `pages/workspace/`: authenticated finance pages.
- `components/`: reusable UI grouped by product area.
- `services/`: Supabase queries and browser-facing domain services.
- `context/`: authentication and theme state.
- `hooks/`: reusable React behavior.
- `lib/`: low-level clients, error mapping, and formatting.
- `styles/`: styles shared by multiple pages.

Put page-only UI beside its page. Move UI reused by two or more pages into `components/<area>`. Keep Supabase queries out of components and pages when a matching service exists.
