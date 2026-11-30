# Predictive budgeting

The **Spending outlook** on the web Dashboard and Budgets pages, and **Budget outlook** on the mobile Overview and Budgets screens, helps users plan spending before they exceed a category limit.

Each category shows recorded spending, a month-end estimate when enough history exists, a warning if the estimate exceeds its budget, and a target for the next seven days (or the days left in the month). Targets allocate the remaining category budget; they are not an available-cash calculation. Income, savings transfers, and transactions after the outlook date do not enter the expense model.

## How forecasts are selected

- **Budget guidance / learning:** fewer than 28 completed calendar days of category history, or fewer than four distinct spending days. Show actuals and targets, without an invented forecast.
- **Recent spending estimate:** the average expense per calendar day over the last 28 completed days, including days with no recorded expense. Used when eligible and the model service is absent, unavailable, or its learned model does not improve on this baseline.
- **Learned forecast:** the Python service can evaluate gradient-boosted regression after at least 84 completed days and 12 spending days in the category. It checks three chronological seven-day periods, refitting on only the history available before each period. It uses the learned model only when its mean absolute error improves on the baseline by more than 5%.

The selected month must be the current local month. Previous and future months show an explanation instead of forward-looking targets. Today's recorded transactions count toward actual spending. Training excludes today because it is incomplete. The month-end forecast adds the unrecorded remainder of today's predicted full-day expense (never below zero), plus predicted spending on future days. This also allows warnings on the final morning of a month. Targets spread the remaining budget across today through month-end, inclusively.

When available, ranges describe errors observed in prior weekly checks, scaled for the remaining forecast horizon. They are not calibrated probabilities or guarantees. The model is a candidate evaluated separately for each category, not a claim of accuracy for every user.

## Start the prediction service

The service is implemented in `ml/`. See [the service guide](../../ml/README.md) for the Python environment, environment file, startup command, authentication, CORS configuration, and tests.

It needs the existing Supabase project URL and **public publishable key**. It verifies each user's access token with Supabase, then queries records using that same token and owner filters. Existing Row Level Security remains active. No database migration or service-role key is needed. The service does not persist users' transaction histories, models, or tokens.

Set these optional client settings and restart the development servers:

```env
# Web .env.local
VITE_PREDICTION_API_URL=http://127.0.0.1:8000

# Mobile mobile/.env.local, physical phone on the same network
EXPO_PUBLIC_PREDICTION_API_URL=http://YOUR_COMPUTER_LAN_ADDRESS:8000
```

These values are the service base URL, without `/v1/budget-forecast`. A simulator or local web browser can use loopback; a physical phone must use a reachable computer address. For phone development, bind the service to `0.0.0.0` on a trusted local network. Production must use HTTPS; configure the exact web origin in `PREDICTION_ALLOWED_ORIGINS`. The server accepts native requests without a browser origin; CORS does not replace its token verification.

Leaving the URL blank keeps the app functional with clearly labeled local averages and budget guidance. A service timeout or invalid response also falls back to local estimates. Errors fetching records show a retry state without interrupting regular budget or dashboard data.

The app does not send transaction descriptions to the model service. The service itself retrieves date, category, and amount data from Supabase. Web and mobile share the fallback and target calculations in `shared/predictiveBudgeting.js`.

## Verification

```sh
npm run test:budgeting
npm run lint
npm run build
```

The service has separate tests described in `ml/README.md`. Its tests use synthetic histories and mocked Supabase responses; they do not change live finance records.

For a signed-in walkthrough, create a budget and record genuine activity. Verify learning and empty states first. With sufficient existing history, compare actual spending and the target against the regular budget cards. A likely overrun should appear even before the existing 80% usage warning. Update a transaction or budget and confirm that the outlook refreshes. Switch months and accounts to verify that old predictions disappear. Stop the prediction service and verify that recent estimates remain labeled correctly.

## Practical limits

Records are manually entered and may be incomplete. Days without entries are treated as zero **recorded** spending, not proof of zero actual spending. The outlook does not predict a verified bank balance or automatically change a user's budgets or spending. Recurring reminders are not added separately because the historical expense model already includes recurring spending patterns; adding them again could double-count expenses. Upcoming bills must fit within the shown budget targets.

The current schema has an account display currency, without a currency per transaction. Forecasts assume amounts share that currency. Changing the display currency does not convert older amounts; currency-aware history needs a separate schema change before mixed-currency forecasting.

History is bounded to the previous 180 days and 10,000 expense transactions. The service verifies complete pagination and the client detects its history cap; neither should silently forecast a truncated history. Training is performed on request and limited to two concurrent requests per service process. Production hosting should add rate limits, performance monitoring, and request limits before a broad rollout. The service must be deployed separately from the existing static frontend.
