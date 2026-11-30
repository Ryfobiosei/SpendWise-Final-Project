# Expense capture, wallets, debts, and payday setup

The web and mobile clients share parsing, review validation, and stable entry
identifiers. New SQL is required for the draft inbox, shortcuts, reminder
preferences, wallets, debts, payday reservations, and reset-safe offline syncing.
Document scanning additionally uses an authenticated Supabase Edge Function.

## Database setup

Apply these migrations after the existing SpendWise migrations, in order:

1. `supabase/migrations/20261105120000_expense_capture.sql`
2. `supabase/migrations/20261105130000_wallets_debts_payday.sql`
3. `supabase/migrations/20261105140000_financial_insight_feedback.sql`

They can be run in the existing SpendWise project's SQL Editor. Existing
transactions are retained, with no wallet assigned. Wallet opening balances are
starting amounts; they are not income. The existing profile currency applies
to every wallet; these migrations do not implement currency conversion.

Both migrations update the password-confirmed reset function. Reset clears
drafts, shortcuts, reminder preferences, wallets, debts and repayments, payday
plans, and existing financial records together. It advances the profile's
`financial_data_epoch`. Offline entries and old drafts retain their original
epoch, so attempts to submit them after reset are rejected.

Expense batch saves validate owner-matched categories and wallets and commit
atomically. Reusing an entry ID with the exact same details is an acknowledged
retry; changing details under a saved ID is rejected. Transfer and debt-payment
RPCs also preserve request IDs to prevent duplicate ledger movements on retry.
The backend calculates wallet balances from opening amounts, assigned income
and expenses, and signed ledger entries. Transfer and loan principal are ledger
movements; transfer fees and interest use ordinary categories.

Payday plans reserve amounts without moving money. A plan cannot exceed its
income or the combined wallet balance remaining after other active plans.
Completing a plan releases its reservations and cannot reactivate the old plan.
Users must record real payments and savings contributions separately. These
are recorded balances and plans, not a verified bank balance.

## Receipt and invoice scanning

Deploy `supabase/functions/extract-expenses` to the same Supabase project as
SpendWise Auth. The function independently verifies the caller's bearer token.
The `verify_jwt = false` setting in `supabase/config.toml` disables only the
legacy gateway check, not authentication in the handler.

Configure these server-only Supabase Edge Function secrets:

```dotenv
GEMINI_API_KEY=your-server-only-gemini-key
EXPENSE_EXTRACTION_PROVIDER=gemini
GEMINI_EXTRACTION_MODEL=gemini-3.8-flash
EXPENSE_EXTRACTION_ALLOWED_ORIGINS=https://your-spendwise-domain.example
```

Gemini is the default provider, with `gemini-3.8-flash` as its optional model default.
Create the key in Google AI Studio and save it only in Supabase Edge Function
secrets. Free-tier terms may allow provider product improvement using submitted
content; use synthetic receipts during evaluation and review the provider terms
before processing real financial documents. Kimi can be configured as an
automatic backup, without changing the app or exposing a key to a device:

```dotenv
EXPENSE_EXTRACTION_PROVIDER=kimi
KIMI_API_KEY=your-server-only-kimi-key
KIMI_EXTRACTION_MODEL=kimi-k2.6
```

Keep `EXPENSE_EXTRACTION_PROVIDER=gemini` for the primary scanner. When Gemini
returns a 429 overload response, a 5xx service failure, or a network timeout,
the function makes one Kimi retry. It does not retry unreadable documents,
blocked content, invalid credentials, or malformed requests. Set
`EXPENSE_EXTRACTION_PROVIDER=kimi` only if you intentionally want Kimi to be
the primary scanner.
Kimi receives images directly as Base64. For a PDF it receives a temporary
file upload, extracted text is read for this one request, and the function
immediately requests deletion of that uploaded file. To select the optional
OpenAI provider, set `EXPENSE_EXTRACTION_PROVIDER=openai`, `OPENAI_API_KEY`,
and optionally `EXPENSE_EXTRACTION_MODEL` (default `gpt-4.1-mini`). Provider
selection is deployment-wide; it is deliberately not a user-facing preference,
since it selects which server account is billed. Origin settings
accept a comma-separated list of exact web origins; omit the setting during
local development for wildcard CORS. Native clients do not send a browser
Origin and still require a valid signed-in access token. Do not put the API key
in a `VITE_` or `EXPO_PUBLIC_` variable, app bundle, or source control.

For a linked Supabase CLI installation:

```sh
supabase secrets set --env-file /path/to/server-secrets.env
supabase functions deploy extract-expenses
```

The server accepts JPEG, PNG, WebP, and PDF up to 8 MiB, checks file signatures,
and sends the document to the configured provider only when the user requests a
scan. Gemini uses Generate Content with a JSON response schema. Kimi K2.6 uses
its JSON mode with tools disabled; its response still passes independent strict
validation before SpendWise shows it. The optional OpenAI provider uses Responses
with `store: false`. All providers use a request timeout and independent
validation of the result.
The original attachment is not stored in the SpendWise inbox; saved drafts
retain extracted rows and document metadata. The model provider processes the
document under the configured API account's data policies; `store: false` is
not a promise about every provider retention policy.

Limits are enforced in the database per user: five attempts per minute and
fifty per UTC day. Financial reset does not reset these limits. Missing secrets,
missing migration, an unreadable document, an unsupported file, service errors,
and provider refusals produce explicit errors with manual entry available.

Gemini model capabilities are documented in
[Google AI Studio](https://aistudio.google.com/docs/models/gemini-3.8-flash).
Kimi backup configuration follows the official [Kimi API
overview](https://www.kimi.ai/help/kimi-api/api-overview), [vision input
guide](https://platform.kimi.ai/docs/guide/use-kimi-vision-model), and
[structured-output guide](https://platform.kimi.ai/docs/guide/response_format).
The optional OpenAI implementation follows official documentation for
[file inputs](https://developers.openai.com/api/docs/guides/file-inputs),
[structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs),
and the [GPT-4.1 mini model](https://developers.openai.com/api/docs/models/gpt-4.1-mini).

## Spending-pattern review and adaptive coaching

The web Analytics page and mobile Insights page perform explainable checks
locally on the signed-in owner's recorded expense history from the past 180
days. They flag possible duplicate entries, unusual values against a robust
prior median, category increases, higher recurring payments, and repeated
small purchases. A flag is a prompt to review, never a fraud determination or
a claim that a purchase was unwanted.

The feedback migration adds an owner-scoped `financial_insight_feedback`
table. Marking a flag as expected dismisses that flag. Marking a coaching
suggestion helpful or not useful only uses smoothed feedback to rank later
suggestions of that type. It does not train on third-party data, make credit or
eligibility decisions, or claim that a suggestion changes a financial outcome.

## Invoice payment integrity

Unpaid invoices stay in the draft inbox and do not count toward spending. A
payment uses `record_capture_invoice_payment` to save actual expense rows and
advance the invoice's `source.paidTotal` in one transaction. Partial payments
cannot exceed the remaining total. Retrying with the same row IDs acknowledges
the same payment instead of counting it twice. The original invoice total,
item rows, and recorded payment history are protected after the first payment.
The UI should use new transaction IDs for a new partial payment and retain the
original item rows in the stored invoice draft.

Tax, fees, and discounts must reconcile with the document total. Scanning
returns uncertainty warnings and leaves unreadable amounts null for review.
Foreign-currency documents are not silently converted to the profile currency.

## Verification

Run the mocked extraction checks without sending documents or changing live
data:

```sh
node --test supabase/functions/extract-expenses/handler.test.js
```

In a development project with two test accounts, verify:

- Each account sees only its own drafts, preferences, wallets, debts, and plans.
- A wallet transfer changes the two balances but only its fee affects spending.
- Borrowed principal increases a wallet without income; repayment reduces the
  debt and wallet, while interest is categorized separately.
- Partial invoice payments update the unpaid total once, including after retry.
- Payday plans cannot reserve funds already reserved by another active plan.
- A reset clears the new records, keeps the account, and rejects queued entries
  and drafts carrying the previous epoch.

Tests using injected Auth, provider responses, and a local PostgreSQL-compatible
runtime do not establish live provider credentials or a deployed Edge Function.
