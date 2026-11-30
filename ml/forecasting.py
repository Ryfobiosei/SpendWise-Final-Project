"""Forecast recorded category spending without using future observations.

Each request trains ephemeral models on one account's completed calendar days.
The current day's recorded expenses contribute to actuals, never to training.
"""

from __future__ import annotations

import calendar
import math
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal, ROUND_DOWN, ROUND_HALF_UP
from typing import Any

import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor

HISTORY_DAYS = 180
BASELINE_DAYS = 28
MODEL_DAYS = 84
VALIDATION_DAYS = 7
VALIDATION_BLOCKS = 3
MODEL_VERSION = "category-spending-v1"


def money(value: float | Decimal) -> float:
    return float(Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def _positive_amount(value: Any) -> float:
    amount = float(value)
    if not math.isfinite(amount) or amount <= 0:
        raise ValueError("Recorded amounts must be finite and positive.")
    return amount


def _features(history: list[float], day: date) -> list[float]:
    """All spending features precede `day`, including recursive forecasts."""
    weekday = [float(day.weekday() == index) for index in range(7)]
    return [
        history[-1], history[-7], history[-14], history[-28],
        float(np.mean(history[-7:])), float(np.mean(history[-28:])),
        float(np.std(history[-28:])),
        math.sin(2 * math.pi * day.day / 31),
        math.cos(2 * math.pi * day.day / 31),
        *weekday,
    ]


def _new_model() -> HistGradientBoostingRegressor:
    return HistGradientBoostingRegressor(
        loss="squared_error", max_iter=75, learning_rate=0.08,
        max_leaf_nodes=7, min_samples_leaf=5, l2_regularization=1.0,
        early_stopping=False, random_state=42,
    )


def _fit_model(values: list[float], first_day: date):
    features = [_features(values[:index], first_day + timedelta(days=index))
                for index in range(BASELINE_DAYS, len(values))]
    model = _new_model()
    model.fit(np.asarray(features), np.asarray(values[BASELINE_DAYS:]))
    return model


def _predict_model(model, values: list[float], first_day: date, horizon: int) -> list[float]:
    predictions = []
    history = list(values)
    # A backstop protects users from an unstable recursive extrapolation. It is
    # based only on the training prefix, never on validation or future actuals.
    cap = max(max(values, default=0.0) * 3, float(np.mean(values[-28:])) * 5)
    for _ in range(horizon):
        day = first_day + timedelta(days=len(history))
        predicted = float(model.predict(np.asarray([_features(history, day)]))[0])
        if not math.isfinite(predicted):
            raise ValueError("The model returned an invalid prediction.")
        predicted = min(cap, max(0.0, predicted))
        predictions.append(predicted)
        history.append(predicted)
    return predictions


def _baseline(values: list[float], horizon: int) -> list[float]:
    return [float(np.mean(values[-BASELINE_DAYS:]))] * horizon


def _backtest(values: list[float], first_day: date, include_model: bool) -> dict:
    """Compare totals in three future 7-day blocks, fitting each prefix anew."""
    baseline_errors = []
    model_errors = []
    origins = [len(values) - VALIDATION_DAYS * blocks
               for blocks in range(VALIDATION_BLOCKS, 0, -1)]
    for origin in origins:
        if origin < BASELINE_DAYS:
            continue
        history = values[:origin]
        actual = sum(values[origin:origin + VALIDATION_DAYS])
        baseline_errors.append(actual - sum(_baseline(history, VALIDATION_DAYS)))
        if include_model:
            model = _fit_model(history, first_day)
            prediction = sum(_predict_model(model, history, first_day, VALIDATION_DAYS))
            model_errors.append(actual - prediction)
    baseline_mae = float(np.mean(np.abs(baseline_errors))) if baseline_errors else None
    model_mae = float(np.mean(np.abs(model_errors))) if model_errors else None
    return {
        "baseline_errors": baseline_errors, "model_errors": model_errors,
        "baseline_mae": baseline_mae, "model_mae": model_mae,
    }


def _select_method(backtest: dict) -> str:
    """Require all three holdout blocks and a meaningful 5% improvement."""
    if (len(backtest["model_errors"]) == VALIDATION_BLOCKS
            and backtest["baseline_mae"] is not None
            and backtest["model_mae"] is not None
            and backtest["model_mae"] < backtest["baseline_mae"] * 0.95):
        return "gradient-boosting"
    return "recent-average"


def _forecast_category(values: list[float], first_day: date, horizon: int, recorded_today: float = 0.0) -> dict:
    spending_days = sum(value > 0 for value in values)
    if len(values) < BASELINE_DAYS or spending_days < 4:
        return {"method": "budget-only", "future": None, "spread": None, "validation": None}

    eligible = len(values) >= MODEL_DAYS and spending_days >= 12
    backtest = _backtest(values, first_day, include_model=eligible)
    method = _select_method(backtest)
    # values ends yesterday. Today's actuals may still be partial: reserve the
    # unrecorded portion of the full-day prediction, then add subsequent days.
    # Today's actuals never enter training or recursive prediction features.
    if method == "gradient-boosting":
        model = _fit_model(values, first_day)
        predictions = _predict_model(model, values, first_day, horizon + 1)
        errors = backtest["model_errors"]
    else:
        predictions = _baseline(values, horizon + 1)
        errors = backtest["baseline_errors"]

    # This is an empirical error range, not a calibrated confidence interval.
    # Use the worst observed weekly block error and scale to the horizon.
    spread = max(abs(error) for error in errors) * max(1, (horizon + 1) / 7) if errors else None
    return {
        "method": method,
        "future": max(predictions[0] - recorded_today, 0.0) + sum(predictions[1:]),
        "spread": spread,
        "validation": {
            "modelMae": backtest["model_mae"],
            "baselineMae": backtest["baseline_mae"],
            "horizonDays": VALIDATION_DAYS,
            "blocks": len(errors),
        },
    }


def build_forecast(budgets: list[dict], transactions: list[dict], as_of: date) -> dict:
    month = as_of.strftime("%Y-%m")
    month_start = as_of.replace(day=1)
    month_end = as_of.replace(day=calendar.monthrange(as_of.year, as_of.month)[1])
    horizon = (month_end - as_of).days
    days_remaining = horizon + 1
    history_start = as_of - timedelta(days=HISTORY_DAYS)
    by_category = defaultdict(lambda: defaultdict(float))
    for row in transactions:
        if row.get("type", "expense") != "expense":
            continue
        recorded = date.fromisoformat(str(row["transaction_date"]))
        if not history_start <= recorded <= as_of:
            continue
        by_category[row["category_id"]][recorded] += _positive_amount(row["amount"])

    categories = []
    for budget in budgets:
        category_id = budget["category_id"]
        daily = by_category[category_id]
        limit = money(_positive_amount(budget["amount"]))
        spent = money(sum(value for day, value in daily.items() if day >= month_start))
        remaining = money(max(0, limit - spent))
        first_day = min(daily, default=as_of)
        complete_days = max(0, (as_of - first_day).days)
        values = [daily.get(first_day + timedelta(days=index), 0.0)
                  for index in range(complete_days)]
        result = _forecast_category(values, first_day, horizon, recorded_today=daily.get(as_of, 0.0))
        forecast = money(spent + result["future"]) if result["future"] is not None else None
        lower = money(max(spent, forecast - result["spread"])) if forecast is not None and result["spread"] is not None else None
        upper = money(forecast + result["spread"]) if forecast is not None and result["spread"] is not None else None
        weekly_target = float((Decimal(str(remaining)) * min(7, days_remaining) / days_remaining)
                              .quantize(Decimal("0.01"), rounding=ROUND_DOWN))
        risk = ("over-budget" if spent > limit else "at-risk" if forecast is not None and forecast > limit
                else "within-budget" if forecast is not None else "learning")
        categories.append({
            "budgetId": budget["id"], "categoryId": category_id,
            "categoryName": (budget.get("category") or {}).get("name", "Expense category"),
            "limit": limit, "spent": spent, "remaining": remaining,
            "forecast": forecast, "lower": lower, "upper": upper,
            "weeklyTarget": weekly_target, "daysRemaining": days_remaining,
            "risk": risk, "method": result["method"], "validation": result["validation"],
        })
    return {"month": month, "asOf": as_of.isoformat(), "status": "ready",
            "source": "prediction-service", "reason": None, "categories": categories,
            "modelVersion": MODEL_VERSION}
