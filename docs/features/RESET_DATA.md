# Reset financial data

Web and mobile Settings include **Start fresh → Reset my data**. Users enter
their current sign-in password, acknowledge permanent deletion, and choose
**Permanently reset my data**. Cancel clears the password and confirmation.

The reset removes the account's transactions, budgets, savings goals, savings
movements, recurring reminders, custom categories, and weekly-summary delivery
tracking. Charts and predictions are derived from these records and start fresh.
It restores the five starter categories and sets onboarding back to incomplete.
Auth credentials, profile name, currency, appearance preference, and welcome-email
delivery bookkeeping are retained. No funds are transferred or deleted from a
bank or mobile-money account.

## Backend setup

The reset database function and Edge Function were installed on the existing
SpendWise project (`amquejsiltohejittser`) on 1 November 2026. Live checks verified
that the endpoint responds with CORS headers, rejects missing/invalid sessions,
and restricts direct RPC execution to the service role. No live user records
were reset during deployment. The following steps apply to new deployments.

The UI requires both the database function and the Edge Function below. The
client's public Supabase key cannot deploy them.

1. Ensure the savings-goal and money-habits migrations have been applied.
2. Apply
   [`20261101120000_reset_financial_data.sql`](../../supabase/migrations/20261101120000_reset_financial_data.sql)
   in the project's Supabase SQL Editor, or through your existing migration
   workflow. Applying this migration creates the operation; it does not reset
   any account.
3. Deploy the Edge Function to that same project using an authenticated CLI:

   ```sh
   npx supabase functions deploy reset-financial-data --project-ref YOUR_PROJECT_REF
   ```

   `supabase/config.toml` disables the legacy gateway JWT check for this function.
   The handler independently verifies the bearer token with Supabase Auth on
   every request and checks the current password. It supports modern
   `SUPABASE_PUBLISHABLE_KEYS` / `SUPABASE_SECRET_KEYS` runtime maps and legacy
   environment variables. Never place administrative keys in web/mobile config.

Password verification uses Supabase password sign-in on a temporary server
client, subject to Auth rate limits. Projects that enable login CAPTCHA must
also integrate their CAPTCHA challenge into this flow before enabling reset.
Accounts created with a social provider need to set a password first using the
existing password recovery flow. Passwords are not trimmed, stored, or logged.

## Security and failure handling

- The account ID and email come from Auth's verified token, never request input.
- Both the bearer token and current password are required. The verified password
  session must belong to the same account.
- Only the service role can execute the database function; calling the RPC from
  a browser cannot bypass password verification.
- Deletion and starter-category recreation run as one database transaction.
  Any SQL failure rolls back all changes.
- Only the temporary password-verification session is signed out afterwards.
- Web success provides a dashboard link that reloads the app. Mobile invalidates
  outstanding refreshes, clears its financial state, and reloads the Overview.
- A lost HTTP response can leave the outcome uncertain; users are told to refresh
  and check the data before retrying.

Auth integration follows the [Supabase Edge Function authentication guidance](https://supabase.com/docs/guides/functions/auth).

## Verification

```sh
npm run test:reset
npm run lint
npm run build
node --test mobile/tests/MonthRefresh.test.cjs
```

The database integration test executes the real migrations in an isolated
PostgreSQL runtime with two synthetic accounts. It tests privilege restrictions,
complete deletion, account isolation, preserved settings, restored categories,
and rollback after a forced failure following the deletes. It never connects to
the live project. To run it without adding a project dependency:

```sh
npm install --prefix /tmp/spendwise-reset-db-tests --ignore-scripts @electric-sql/pglite@0.5.14
node supabase/tests/reset_financial_data.mjs /tmp/spendwise-reset-db-tests/node_modules/@electric-sql/pglite/dist/index.js
```

For a deployed walkthrough use disposable test accounts with synthetic records:
confirm cancellation makes no request, an incorrect password leaves data intact,
and a correct password resets only that account. Check the reopened first-run
setup and all empty financial screens on both web and mobile.
