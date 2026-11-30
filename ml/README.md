# Spending prediction service

This optional Python service powers SpendWise's predictive budgeting. It trains
small, account-specific gradient-boosted models from recorded category expenses.
Web and Expo clients use the same endpoint. Existing tables and Row Level Security
are sufficient; this service does not require a database migration.

## Run locally

Use Python 3.10 or newer. From the repository root:

```sh
python3 -m venv ml/.venv
ml/.venv/bin/python -m pip install -r ml/requirements.txt
cp ml/.env.example ml/.env.local
```

Fill in `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in `ml/.env.local` using
the same project as the app. Only a public publishable key or legacy anon key
is accepted. Secret and service-role keys are rejected.

```sh
ml/.venv/bin/python -m uvicorn ml.app:app --env-file ml/.env.local --port 8000 --no-access-log
```

Set `VITE_PREDICTION_API_URL=http://localhost:8000` for the web app and restart
Vite. For Expo, set `EXPO_PUBLIC_PREDICTION_API_URL` to this service's reachable
URL and restart Metro. A physical phone needs the computer's LAN address rather
than `localhost`; start Uvicorn with `--host 0.0.0.0` for that development setup.
Expo web also needs its exact origin in `PREDICTION_ALLOWED_ORIGINS`.

Configure `PREDICTION_ALLOWED_ORIGINS` with comma-separated exact web origins,
including the production app origin. Wildcards and origins with URL paths are
rejected. Native apps authenticate with the same bearer token; CORS governs
browser requests only. Use HTTPS for deployed clients and the prediction service.
No hosting account or remote deployment is created by these files.

`GET /health` returns `{"status":"ok"}` only when service configuration is valid.
It does not verify database connectivity.

## API

`POST /v1/budget-forecast` accepts the current local date and month:

```json
{ "month": "2026-10", "asOf": "2026-10-21" }
```

Send `Authorization: Bearer <signed-in Supabase access token>`. Dates within one
UTC day of the service clock are accepted to accommodate device time zones.
Historical and future-month forecasts are handled as budget guidance by clients.
The service never accepts a caller-supplied user ID.

The response includes `month`, `asOf`, `status`, `source`, `reason`, `categories`,
and `modelVersion`. Each category includes the budget limit, recorded spending,
remaining budget, estimated month-end spending and empirical range where
available, a weekly target, risk, chosen method, and validation errors.

Methods are `budget-only`, `recent-average`, or `gradient-boosting`. The API source
is `prediction-service`; the method still determines whether a learned model
was selected. A ready response can contain only budget guidance for new accounts.

The app remains usable with budget guidance and average-based estimates when
the optional service is not configured or is unavailable. It never labels those
fallbacks as a trained model.

## Model and evaluation

- Read at most the preceding 180 calendar days of expense transactions. Fetch
  only category, amount, date, and ID, with exact-count pagination. More than
  10,000 transactions or an unverifiable/incomplete history produces an error,
  rather than a prediction from a silently truncated subset.
- Start each category's daily series at its first observed expense and fill
  subsequent missing dates with zeros. These zeros represent no _recorded_
  expense; they do not establish that a user recorded everything.
- Exclude today's partial day from training. Include expenses recorded today
  in actual spending, reserve any positive difference between today's full-day
  prediction and today's recorded amount, and add predictions for subsequent
  days through month-end. Today's actuals do not enter model training or
  recursive features. This can warn about overspending even early on the final
  day of the month, without counting today's recorded expenses twice.
- Use a trailing-28-day daily average once there are at least 28 completed days
  and four distinct completed spending dates. Otherwise return budget-only
  guidance with a null forecast.
- Consider a histogram gradient-boosted regressor only with at least 84
  completed days and 12 spending dates. Features use past spending lags, recent
  averages and variability, weekday, and day-of-month.
- Fit anew at three chronological origins and predict each following seven-day
  block recursively. All spending features come from the training prefix or
  recursive predictions. No future actuals or shuffled validation splits enter
  training or feature construction.
- Select ML only when the mean absolute error of seven-day totals improves the
  recent-average baseline by more than 5%. Otherwise retain the baseline. A
  zero-error baseline cannot be displaced by a tied model.
- Report unrounded validation MAEs so model selection is auditable even for
  small amounts. Money displayed in results is rounded to cents.
- The range uses the largest absolute held-out weekly error, scaled for the
  remaining horizon. It is an empirical error range with **no guaranteed
  coverage probability**. It is null when no backtest block exists. Longer
  month-end horizons have not been directly validated by this first model.

Predicted month-end spending cannot fall below recorded spending. The weekly
target is budget arithmetic: remaining category budget, divided across days
including today, multiplied by the next seven days (or fewer at month-end),
rounded down to cents. It is a spending pace toward a chosen budget, not a bank
balance or an assertion that the money is available. Targets never increase
budgets or change records automatically.

Recurring reminders are not added to predictions. Their related transactions
already contribute to total recorded category spending; adding reminders would
risk counting a bill twice. The first model has no reliable transaction-to-bill
link for separating scheduled and discretionary costs.

## Authentication and data handling

Supabase verifies the bearer token through `/auth/v1/user`. The resulting user
ID scopes every query, while the caller's original token and public key keep
Supabase RLS active. A token is never replaced with privileged credentials.
Financial rows, model objects, and access tokens exist only during the request;
they are not persisted or shared between users. Training is limited to two
concurrent requests per process. For production, apply normal per-account
request limits at the hosting gateway and avoid logging authorization headers
or response bodies.

Records are manual and may be incomplete. The database does not attach a
currency to each transaction, so the service assumes a consistent currency in
each account's history and does not convert currencies. Forecasts do not verify
bank balances, prove affordability, or guarantee prevention of overspending.

## Tests

```sh
ml/.venv/bin/python -m unittest discover -s ml/tests -v
```

Tests use synthetic data and mocked Supabase responses. They cover cold starts,
missing dates, budget arithmetic, future-data exclusion, chronological model
evaluation, the model-selection gate, empirical ranges, token forwarding, user
scoping, pagination and count validation, invalid dates, configuration, and CORS.
They do not contact or alter the live Supabase project. A live signed-in check
is still required after service deployment and app configuration.
