# Local statement and receipt reading

The local copy now treats statement upload as the main monthly account-update
workflow. In monthly mode, ordinary money received is suggested as income and
ordinary money sent as spending. Explicit own-account transfers and cash movements
stay separate; loans, refunds and other unclear entries require review. Source
amount signs and verified debit/credit evidence determine direction.

The current local settings are `DOCUMENT_AI_TRANSFER_POLICY=own-accounts`,
`VITE_DOCUMENT_TRANSFER_POLICY=own-accounts` and
`DOCUMENT_AI_DIRECTION_FALLBACK=cashflow`. The earlier person-to-person/transfer-only
settings are optional alternatives, not the current monthly default. Suggestions
remain reviewable; income here describes recorded cash flow, not a claim of
verified earnings or taxable income.

This project copy can read financial documents on the Mac using the existing
Qwen3 1.7B 4-bit model. The web client sends uploads to its own local Vite server;
the server verifies the Supabase session and existing scanning quota, then calls
the loopback finance model service. PDF text extraction, image OCR and model
inference are local. Extraction never falls back to a cloud model.

Supabase still provides sign-in and stores details you explicitly save. Local
document processing does not make the entire application offline.

## Start this copy

Statement review also suggests categories from descriptions/references and your
confirmed saved choices. Suggestions only use existing categories of the matching
income/expense type. Generic payment wording is ignored by the history matcher;
uncertain expense suggestions default to the existing **Bills** category. Income without a supported category remains **Uncategorized**. Transfers require no income/expense
category. Use **Income/expenses without a category** to locate missing choices.

**Assign a category to several entries** applies to included, matching-type rows
in the current filtered view. **Only uncategorized entries** is on by default;
turn it off explicitly to replace existing choices. Category changes reset review
status. They are preview edits, and nothing is saved until you import. Confirmed
imported category choices become available to the existing local history learner
on future statement reads; this does not fine-tune the language model.

From the project root:

```sh
npm run dev:local-ai
```

Open http://127.0.0.1:5174 and sign in. Use **Statement Imports** for bank/MoMo
statements or **Transactions → Scan document** for receipts/invoices. Review all
values before saving. Nothing is imported by extraction alone. Keep the local
services running while scanning.

The launcher starts the finance service on port 8002 and this Vite web copy on 5174. It leaves StudyAI's separate services unchanged. Logs and process IDs are
under `.local-run/`, which is ignored by Git. Re-running the command checks
existing services before starting missing ones.

## Configuration

Create a private `.env.local` with the public Supabase settings and the following reader settings:

- `VITE_DOCUMENT_EXTRACTION_PROVIDER=local` selects local reading for this web build.
- `DOCUMENT_AI_API_KEY` is a random private loopback access token, not a cloud AI
  provider key. Keep it server-side; never prefix it with `VITE_` or commit it.
- `DOCUMENT_AI_PROJECT` and `DOCUMENT_AI_PYTHON` can override the launcher's current
  local model project and Python environment paths when moving to another Mac.

The middleware works in Vite development and Vite preview. A static hosted build
alone cannot run the Mac's Python model or local middleware. Do not publish a
local-configured build as a hosted deployment. Mobile clients retain their
existing configuration; using the Mac from a phone needs a separately secured,
reachable companion service rather than phone-local `127.0.0.1`.

## Extraction and limits

- Existing upload limit: 8 MB. Finance service limit: 40 PDF pages, 500 statement
  rows, 100 receipt items. Clear PNG/JPEG/WebP images are supported through local
  English OCR. Scanned PDFs use local OCR when no readable text is present.
- Statement rows currently need a date at the beginning of the extracted line.
  ISO dates and written-month dates are supported. Ambiguous numeric dates stay
  empty unless the document explicitly declares `DD/MM/YYYY`.
- Financial amounts need decimal notation such as `25.50`; unsupported layouts,
  whole-number-only amounts, missing currencies or uncertain extraction may
  require manual entry. This is not a claim of support for every bank or receipt.
- Statement currency must be explicit in the document. Account settings never
  supply missing document currency. Mixed supported currencies are rejected.
- Monetary tokens and descriptions must occur on their source rows. Rows cannot
  be duplicated or omitted by model output. Obvious receipt payment/subtotal
  labels are handled by code. Running balances are checked where a supported
  balance column and prior balance are available. This is not full bank
  reconciliation or a proof that OCR preserved every original transaction.
- Every result is low confidence and must be reviewed. Unknown statement types
  remain excluded until classified. No new training or adapter activation is
  involved; rejected StudyAI adapters are not used for financial extraction.
- Raw uploads use temporary processing files and are not stored by the reader.
  Saved drafts and confirmed transactions follow the existing application flow.

## Verification

The supplied ECG PowerApp receipt and a 12-page MoMo statement were also tested
through the actual local model bridge and existing review normalizers. ECG's
spaced “Amount to Pay” label is a total, not another item, and written-month
dates are preserved despite blank PDF padding. The MoMo table reader copies
amounts, transaction IDs, fees and taxes from their named columns and keeps
phone/account-name columns out of descriptions. The local model suggests types
from distinct payment labels rather than rewriting every financial row. The
current monthly cash-flow mode suggests ordinary receipts as income and sends as
spending. Own-account and cash transfers stay separate, with unclear purposes
flagged for review.
Unreconciled printed running balances are flagged; no wallet balance is changed.
Real-document check results are metadata only; these PDFs were not added to
training and no financial records were imported during verification.

The full web repository verification passed: repository checks, formatting,
lint (existing warnings), typecheck, 121 tests and production build. The model
project's regression suite also passed. Actual local OCR/model uploads passed
for synthetic receipt PNG, JPEG, WebP and text PDF, plus a three-transaction
statement PDF. The real model bridge and existing SpendWise normalizers produced
the expected amounts and preserved mandatory review. Missing/invalid web
sessions were rejected with 401. No financial records were saved during testing.

These are development fixtures, not a representative accuracy benchmark for
real bank statements. A signed-in browser save/import was not exercised in this
integration test. Broader bank layouts and real receipt quality need further
evaluation before production use.
