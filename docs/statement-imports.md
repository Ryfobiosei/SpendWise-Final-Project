# Statement Imports

## Monthly account updates in the local copy

Use **Update from statement** on the dashboard to make a monthly MoMo/bank PDF
the main activity input. Select its account, read the file, choose a covered month
or all covered months, resolve categories/exceptions, then choose **Review monthly
update** and **Confirm account update**. Manual capture remains available for cash
or activity absent from a statement.

The confirmation separates recorded opening funds, new money received, new money
sent (already including fees), and the projected recorded balance. Supported MoMo
files also expose the last printed transaction balance for each covered month.
That figure is a comparison dated to the source, not a live bank balance and not
an instruction to overwrite a wallet. Check starting balances, excluded activity
and overlaps before acknowledging a difference.

Set a new account's carried-forward balance once before its first imported
transaction. Starting balances are not income and are not reset each month.
An unavailable source opening balance is not invented. Existing accounts and
previously imported classifications are not silently rewritten.

Confirmed income/expense rows go to the existing transactions table and therefore
feed reports, recorded budget spending and predictions. Own-account/cash transfer
rows use the existing signed wallet ledger and remain outside income/spending.
Wallet funds are opening balance plus recorded signed activity; remaining cash is
not itself new income. The dashboard now uses recorded account funds rather than
income minus expenses alone, and reports unassigned entries separately so they
cannot be counted again on top of an account starting balance. Goals are reserved
from the displayed funds estimate; planned bills have not been deducted.

Already imported account references are checked before confirmation and again by
the atomic database import. They are omitted from new projections and never
silently recategorized. Similar manual entries, including entries with no account,
need review. Match/assign an existing entry in Activity or explicitly confirm it is
a different transaction. Duplicate protection without provider references remains
approximate. No new database migration is needed for this local workflow.

The isolated PostgreSQL test now proves monthly imports update wallet balances,
income/spending reports and budget spending, and checks repeated/overlapping
imports and rollback. It does not change any live Supabase records.

This copy also supports [local document AI](local-document-ai.md). With
`VITE_DOCUMENT_EXTRACTION_PROVIDER=local`, the local web server reads statements
on the Mac instead of invoking the cloud scanner described below. Supabase
authentication, quotas, review and confirmed imports still apply.

Statement Imports is a separate, optional feature. Existing transaction entry,
receipt scanning, wallet management, reports and predictive budgeting remain
available. Web: **Statement Imports** in the dashboard sidebar. Mobile:
**More → Statement Imports**.

## Workflow

1. Create or select a separate wallet for each bank or MoMo account. Names can
   identify the provider and account (for example, “MTN MoMo” or “GCB salary”).
2. Allow processing and upload a monthly PDF, JPEG, PNG or WebP statement, up to
   8 MB and 500 posted transactions. Encrypted PDFs must be unlocked first.
3. Review the extracted income, spending, dates, fees and categories. Unknown
   entries start excluded. Uncertain entries must be reviewed before saving.
   A transfer means a movement between the user's own accounts; ordinary mobile
   money payments, withdrawals, deposits, loans and reversals can require review.
4. Import the selected rows atomically. Repeated provider references are skipped
   within their account. If a reference is shared by a payment and a fee, their
   occurrences distinguish them; changed or partial extracts can require review.
   Without references, date/amount/description/occurrence matching is approximate.
   Check overlapping statements and the reported skipped count. Similar manual
   entries require explicit permission to record another distinct entry.
5. Switch between one account and all sources; choose a month to compare income,
   spending and recorded net. These summaries include manual and imported activity
   assigned to each wallet. Unassigned manual activity appears only in all sources.

Imports add actual transactions to existing reports, budgets' recorded spending,
and the existing prediction service's training history. They do not change budget
limits or overwrite prior transactions. Opening/closing statement balances are not
applied automatically; recorded net is not a verified bank balance. Configure a
wallet's opening balance in the existing Wallets feature if needed.

Confirmed transfers create signed account movements outside income and expenses.
Import each account's statement once to record each side. The feature does not
infer ownership from a phone number or guess counterparties. It does not pair or
reconcile transfers across institutions automatically; ambiguous entries require
the user's classification. Fees are spending and should be recorded once.

Category suggestions use account-local Naive Bayes trained from the user's saved
category choices. New accounts receive AI suggestions using their existing
category names and types; invalid or unclear suggestions fall back to the existing
keyword suggestions. Personalized learned suggestions take priority when confident. Correct a category before importing, or edit the
saved transaction through the existing Activity/Transactions feature. Future
imports retrain from those saved choices. History is not sent to the document
provider; category IDs, names and types are supplied as the allowed labels for
extraction. Learned models are not shared between users.

## Backend setup

Apply `supabase/migrations/20261111120000_statement_imports.sql` after the existing
wallet and expense-capture migrations. Deploy the new edge function:

```sh
supabase db push
supabase functions deploy extract-statement
```

The new endpoint reuses the authenticated scanner infrastructure with a separate
statement schema and validation. It uses the existing scanner provider settings:
`EXPENSE_EXTRACTION_PROVIDER`, provider API keys and model settings, and
`EXPENSE_EXTRACTION_ALLOWED_ORIGINS`. It shares the existing per-user scanning
quota. Keep provider credentials in Supabase function secrets, never in clients.
See the existing extraction setup in the Supabase README.

The original uploaded file is not stored in SpendWise. The selected document is
sent to the configured external AI provider; its own data handling policies apply.
Imported financial details and deduplication keys are stored under the user's
ownership. History loads use the signed-in client's RLS-protected queries. Imports
verify wallet/category ownership, currency and the financial-data reset epoch in
one database transaction. Per-account database locking serializes concurrent
imports. Reset deletes import keys through the existing transaction/wallet cascades.

Before releasing, apply the migration to a test project and verify an authenticated
statement import, repeated import, overlapping statement, transfers on both sides,
a financial reset and cross-account isolation. Unit tests mock providers; they do
not establish extraction accuracy for every institution or exercise live PostgreSQL.

## Validation

`npm test` covers extraction through all three configured providers, invalid and
incomplete output, category learning and cold-start suggestions, ownership of
category context, source summaries, history completeness and save confirmation.

An isolated PostgreSQL integration test uses PGlite and migration SQL from this
repository. Install the temporary test runtime outside the project and run:

```sh
npm install --prefix /tmp/spendwise-statement-db --ignore-scripts --no-audit --no-fund @electric-sql/pglite
node scripts/test-statement-db.mjs /tmp/spendwise-statement-db/node_modules/@electric-sql/pglite/dist/index.js
```

It checks atomic rollback, exact retry deduplication, similar-entry review, account
and category ownership, RLS and write grants, signed transfers, reset epochs,
currency changes and reset deletion cascades. It creates only an in-memory test
database and does not connect to the live project.

## Real-PDF regression check — 27 November 2026

The database script accepts an optional third argument pointing to private,
normalized extraction JSON (the `transactions`, `currency`, `complete` and
`overview` contract). Do not commit personal fixtures. For example:

```sh
node scripts/test-statement-db.mjs /absolute/path/to/pglite/dist/index.js /private/path/to/normalized-statement.json
```

The real MoMo PDF yielded 300 extracted entries. An isolated database test saved
150, independently prepared an overlapping 199-entry document (49 skipped and
150 added), then retried the full document twice without changing the balance.
Identifiers were compared across all 299 suffix boundaries. This exposed and
fixed separate transaction fees being renumbered when the payment row was absent.
The shared helper now preserves the existing payment `:1` and fee `:2` keys for
canonical separate transaction-fee rows, including reversed ordering.

Monthly income/expense report changes matched the prepared classifications;
transfers affected wallet balances separately. The calculated closing balance
was GHS 575.87 with a zero starting balance, versus GHS 574.25 printed in the
source. The GHS 1.62 mismatch stayed flagged after repeat imports. This does not
establish which source row or starting balance explains the difference, or
independently establish every classification's correctness.

Test category choices and review acknowledgements existed only in the in-memory
database. No statement entries were added to the signed-in account. The browser
session was signed out during the final confirmation check, so that interaction
remains unverified in this pass. The iOS simulator bundle was refreshed, installed and launched with the latest
shared-helper fix. The overlap fix was verified through automated shared and
database tests; the final on-device statement save remains unverified.

## Production deployment — 12 November 2026

- Web: https://spendwise-gh.vercel.app/dashboard/statements
- Vercel project: `spendwise-web`; deployment `dpl_CVYXv3AMUvdpKTYwGD3X4mHwUZ6M`.
- Supabase project: `amquejsiltohejittser` (SpendWise).
- Applied the statement migration in a transaction through the SQL API. The
  existing project has no CLI migration-history table, so older migrations were
  not pushed or replayed.
- Deployed `extract-statement` with the explicitly approved gateway configuration;
  the handler still validates every bearer token through Supabase Auth.
- Verified the import table, RPC signature and RLS in production; verified live
  missing/invalid-token requests return 401; opened the signed-in statement page
  successfully in Chrome.
- No personal statement has been uploaded or imported during deployment.
- iOS production signing is blocked: Apple reports no Developer team for the
  saved Apple account. No App Store submission was performed.
- Android production build completed successfully: `e762d2d2-8958-4033-b5fb-a6fac9a37faa`,
  version `1.0.0`, versionCode `2`. Release bundle:
  https://expo.dev/artifacts/eas/sF-BDLrQGK_YVbQzsF5fK76FPutCNBLRAYJQx7OOgAo.aab
  This is an Android App Bundle for Play distribution, not a directly installable APK.
- User chose to finish with web and Android after the Apple Developer team check.

## Second MoMo PDF regression — 27 November 2026

The new 3-page statement covers 28 October–27 November. All 45 payment amounts,
dates and listed fees matched an independent PDF-text check. The extraction
contains 45 payments plus 18 separate fees: GHS 1,991 received, GHS 1,912.21
principal debits and GHS 11.70 fees. Purpose/category suggestions still require
review. The GHS 67.09 net activity does not reconcile to the printed GHS 0 closing
with a zero opening balance; no opening balance is supplied and many printed row
balances are zero. Do not infer a starting balance or overwrite recorded funds.

The optional fixture regression now supports short documents by sizing batches
dynamically. All 62 suffix boundaries and repeated imports passed for this PDF.
A fourth CLI argument can provide a second normalized statement for a consecutive
import test. With the earlier 300-entry fixture followed by this 63-entry fixture,
24 existing entries were skipped, 39 new entries were saved and a repeat import
added nothing. The combined zero-opening ledger balance was GHS -193.40, which
also requires reconciliation before a real account update. All writes occurred
in the isolated PostgreSQL database; no statement was imported into the user account.
