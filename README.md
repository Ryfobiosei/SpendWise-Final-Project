# SpendWise

SpendWise is a personal finance application for web, iOS and Android. It records income and expenses, imports bank and Mobile Money statements, tracks account balances, and supports budgets, savings goals and purchase planning.

## Main features

- Account registration, email confirmation, sign-in and password recovery.
- Income and expense records with categories, search, filters and monthly reports.
- Reviewable statement and receipt imports, bulk categorisation and duplicate checks.
- Wallet balances, account transfers and balance corrections.
- Monthly category budgets, spending alerts and spending forecasts.
- Savings goals, purchase planning and recurring reminders.
- Mobile offline entry with owner-scoped storage and safe synchronisation.
- Profile, currency and appearance settings, plus password-confirmed financial data reset.

Statement extraction prepares suggestions; users review the results before saving. Recorded balances and forecasts are based on entered/imported data, rather than a live connection to a bank.

## Requirements

- Node.js matching `package.json` (`^20.19.0` or `>=22.12.0`) and npm.
- A Supabase project for authentication, database and Edge Functions.
- Optional: Python and the dependencies in `ml/requirements.txt` for the prediction API.
- Mobile builds require the platform tools described in [mobile setup](mobile/README.md).

## Run the web app

```sh
npm ci
cp .env.example .env.local
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local`, then run:

```sh
npm run dev
```

Use the URL printed by Vite. Configure the corresponding authentication redirect URLs in your Supabase project. Use public client keys in web/mobile settings; keep service-role keys and document-provider secrets on the server. Local environment files are excluded from the submission.

For a new backend, apply the files in `supabase/migrations/` in filename order. The `supabase/manual/` scripts are compatibility/setup alternatives for existing databases; do not run every manual script in addition to the migration history indiscriminately. See [backend structure](supabase/README.md) and the feature guides below.

## Run the mobile app

```sh
cd mobile
npm ci
cp .env.example .env.local
npm start
```

Fill in the public Supabase settings before starting. Use a compatible native development or standalone build to test native features. See [mobile build instructions](mobile/README.md) for iOS, Android, permissions and release builds.

## Document reading and prediction

The local document reader is a separate Python/model service and is **not bundled in this source submission**. It requires its own model installation, environment settings and running host. A static web deployment alone cannot run it. See [local document reading](docs/local-document-ai.md) for the interface and limitations.

```sh
npm run dev:local-ai
```

This optional launcher serves the web app on `http://127.0.0.1:5174` and uses the separately installed finance reader. Set `DOCUMENT_AI_PROJECT` and `DOCUMENT_AI_PYTHON` when using a different installation.

The optional prediction API lives in [ml/](ml/README.md). When it is unavailable or has insufficient history, the application displays labelled recent-average estimates or budget guidance.

## Verify the project

```sh
npm run verify          # repository hygiene, formatting, lint, types, web tests and build
npm run test:mobile     # mobile behaviour and calculation tests
npm run test:ml         # prediction API and forecasting tests
npm run build:mobile    # iOS and Android JavaScript/native asset exports
npm run verify:all      # all checks above; install mobile and Python dependencies first
```

Exports verify bundling; they do not replace a physical-device test or store signing. [Verification notes](docs/testing/VERIFICATION.md) record the manual checks and remaining limits.

## Code map and feature guides

| Area                        | Location                                                                       |
| --------------------------- | ------------------------------------------------------------------------------ |
| Web application             | [src/](src/README.md)                                                          |
| Mobile application          | [mobile/src/](mobile/src/README.md)                                            |
| Shared finance rules        | [shared/](shared/README.md)                                                    |
| Database and Edge Functions | [supabase/](supabase/README.md)                                                |
| Forecasting service         | [ml/](ml/README.md)                                                            |
| Architecture                | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)                                   |
| Statement imports           | [docs/statement-imports.md](docs/statement-imports.md)                         |
| Receipt and invoice capture | [docs/features/EXPENSE_CAPTURE.md](docs/features/EXPENSE_CAPTURE.md)           |
| Prediction setup            | [docs/features/PREDICTIVE_BUDGETING.md](docs/features/PREDICTIVE_BUDGETING.md) |
| Financial data reset        | [docs/features/RESET_DATA.md](docs/features/RESET_DATA.md)                     |

Historical database migrations and compatibility functions are retained to support existing records and reset behaviour. Debt management, Payday Planner and the separate weekly summary interface are retired from the clients.

## Submission and deployment

See [submission notes](docs/SUBMISSION.md) to create a clean source archive. It includes current source, tests, lockfiles and documentation, including uncommitted work; it excludes credentials, dependencies, generated native projects and build output.

For web hosting, build with `npm run build` and publish `dist/`. SPA rewrite rules are included for Vercel and Netlify. Configure the backend, authentication redirects, email delivery and document-reading service for the target environment before deployment. Native releases additionally require platform signing and distribution accounts.
