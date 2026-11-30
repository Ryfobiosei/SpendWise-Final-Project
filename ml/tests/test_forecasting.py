import unittest
from datetime import date, timedelta
from unittest.mock import patch

from ml.forecasting import _backtest, _select_method, build_forecast


AS_OF = date(2026, 10, 21)
BUDGET = {"id": "budget-food", "category_id": "food", "amount": 1000,
          "category": {"name": "Food"}}


def expense(day, amount=10, category="food"):
    return {"category_id": category, "amount": amount, "transaction_date": day.isoformat()}


def history(days, amount=10):
    return [expense(AS_OF - timedelta(days=days - index), amount) for index in range(days)]


class ForecastingTests(unittest.TestCase):
    def category(self, transactions, budget=None, as_of=AS_OF):
        return build_forecast([budget or BUDGET], transactions, as_of)["categories"][0]

    def test_new_account_gets_budget_guidance_without_fabricated_prediction(self):
        result = self.category([])
        self.assertEqual(result["method"], "budget-only")
        self.assertIsNone(result["forecast"])
        self.assertIsNone(result["lower"])
        self.assertEqual(result["risk"], "learning")
        self.assertEqual(result["daysRemaining"], 11)
        self.assertEqual(result["weeklyTarget"], 636.36)

    def test_missing_days_are_zero_filled_only_after_first_record(self):
        result = self.category([expense(AS_OF - timedelta(days=27)), expense(AS_OF)])
        self.assertIsNone(result["forecast"])
        self.assertEqual(result["spent"], 10)
        self.assertEqual(result["remaining"], 990)

    def test_baseline_requires_four_completed_spending_days(self):
        rows = [expense(AS_OF - timedelta(days=days)) for days in (40, 20, 10)]
        self.assertIsNone(self.category(rows)["forecast"])
        rows.append(expense(AS_OF - timedelta(days=5)))
        self.assertEqual(self.category(rows)["method"], "recent-average")

    def test_recent_history_forecasts_using_trailing_28_days(self):
        result = self.category(history(28))
        self.assertEqual(result["method"], "recent-average")
        self.assertEqual(result["spent"], 200)
        self.assertEqual(result["forecast"], 310)
        # No completed historical validation block is available at day 28.
        self.assertIsNone(result["lower"])
        self.assertIsNone(result["upper"])

    def test_model_gate_requires_three_blocks_and_improvement(self):
        backtest = {"model_errors": [1, 1, 1], "baseline_mae": 10, "model_mae": 9}
        self.assertEqual(_select_method(backtest), "gradient-boosting")
        self.assertEqual(_select_method({**backtest, "model_mae": 9.9}), "recent-average")
        self.assertEqual(_select_method({**backtest, "model_errors": [1]}), "recent-average")
        self.assertEqual(_select_method({**backtest, "baseline_mae": 0, "model_mae": 0}), "recent-average")

    def test_backtest_fits_only_chronological_prefixes(self):
        prefixes = []
        with patch("ml.forecasting._fit_model", side_effect=lambda values, first: prefixes.append(list(values)) or object()), \
             patch("ml.forecasting._predict_model", return_value=[1] * 7):
            _backtest(list(range(84)), AS_OF - timedelta(days=84), include_model=True)
        self.assertEqual([len(values) for values in prefixes], [63, 70, 77])
        for values in prefixes:
            self.assertEqual(values, list(range(len(values))))

    def test_today_and_future_values_never_enter_training(self):
        rows = history(91)
        original = self.category(rows)
        changed = self.category(rows + [expense(AS_OF, 100), expense(AS_OF + timedelta(days=1), 1000000)])
        self.assertEqual(changed["method"], original["method"])
        self.assertEqual(changed["validation"], original["validation"])
        # Today's 100 actual replaces the model's expected full-day 10; only
        # the excess 90 increases month-end spending versus the old forecast.
        self.assertEqual(changed["forecast"], original["forecast"] + 90)
        self.assertEqual(changed["spent"], original["spent"] + 100)

    def test_partial_today_preserves_unrecorded_predicted_spending(self):
        rows = history(40)
        original = self.category(rows)
        partial = self.category(rows + [expense(AS_OF, 4)])
        self.assertEqual(partial["spent"], original["spent"] + 4)
        self.assertEqual(partial["forecast"], original["forecast"])
        self.assertEqual(partial["forecast"] - partial["spent"], 106)

    def test_flat_history_keeps_average_when_model_cannot_improve(self):
        result = self.category(history(100))
        self.assertEqual(result["method"], "recent-average")
        self.assertEqual(result["validation"]["baselineMae"], 0)
        self.assertEqual(result["validation"]["modelMae"], 0)

    def test_increasing_history_can_use_real_gradient_boosting(self):
        first = AS_OF - timedelta(days=140)
        rows = [expense(first + timedelta(days=index),
                        10 + index)
                for index in range(140)]
        result = self.category(rows)
        self.assertEqual(result["method"], "gradient-boosting")
        self.assertLess(result["validation"]["modelMae"], result["validation"]["baselineMae"])
        self.assertLessEqual(result["spent"], result["lower"])
        self.assertLessEqual(result["lower"], result["forecast"])
        self.assertLessEqual(result["forecast"], result["upper"])

    def test_amounts_and_categories_remain_separate(self):
        result = self.category([expense(AS_OF, 1100), expense(AS_OF, 9999, "other")])
        self.assertEqual(result["spent"], 1100)
        self.assertEqual(result["remaining"], 0)
        self.assertEqual(result["weeklyTarget"], 0)
        self.assertEqual(result["risk"], "over-budget")

    def test_month_end_reserves_remaining_today_and_target_is_remaining(self):
        last_day = date(2026, 10, 31)
        rows = [expense(last_day - timedelta(days=index), 10) for index in range(1, 41)]
        result = self.category(rows, as_of=last_day)
        self.assertEqual(result["daysRemaining"], 1)
        self.assertEqual(result["forecast"], result["spent"] + 10)
        self.assertEqual(result["weeklyTarget"], result["remaining"])
        self.assertEqual(result["lower"], result["upper"])

    def test_final_day_can_warn_before_the_budget_is_reached(self):
        last_day = date(2026, 10, 31)
        rows = [expense(last_day - timedelta(days=index), 10) for index in range(1, 41)]
        result = self.category(rows, budget={**BUDGET, "amount": 305}, as_of=last_day)
        self.assertEqual(result["spent"], 300)
        self.assertEqual(result["forecast"], 310)
        self.assertEqual(result["risk"], "at-risk")
        self.assertEqual(result["weeklyTarget"], 5)

    def test_february_leap_year_and_round_down(self):
        result = self.category([], budget={**BUDGET, "amount": 1}, as_of=date(2028, 2, 20))
        self.assertEqual(result["daysRemaining"], 10)
        self.assertEqual(result["weeklyTarget"], 0.7)

    def test_invalid_amounts_do_not_produce_predictions(self):
        for amount in (float("inf"), float("nan"), -1):
            with self.subTest(amount=amount), self.assertRaises(ValueError):
                self.category([expense(AS_OF, amount)])


if __name__ == "__main__":
    unittest.main()
