import base64
import json
import unittest
from datetime import date

import httpx
from fastapi.testclient import TestClient

from ml.app import Settings, create_app

USER_ID = "00000000-0000-4000-8000-000000000001"
SETTINGS = Settings("https://example.supabase.co", "sb_publishable_test", ("http://localhost:5173",))
BODY = {"month": "2026-10", "asOf": "2026-10-21"}
AUTH = {"Authorization": "Bearer test-user-token"}


def reply(rows, total=None):
    return httpx.Response(200, json=rows,
                          headers={"content-range": f"0-{max(0, len(rows) - 1)}/{len(rows) if total is None else total}"})


class AppTests(unittest.TestCase):
    def client(self, handler, settings=SETTINGS):
        return TestClient(create_app(settings, transport=httpx.MockTransport(handler),
                                     today=lambda: date(2026, 10, 21)))

    def test_missing_auth_is_rejected_without_database_request(self):
        calls = []
        with self.client(lambda request: calls.append(request)) as client:
            response = client.post("/v1/budget-forecast", json=BODY)
        self.assertEqual(response.status_code, 401)
        self.assertEqual(calls, [])

    def test_invalid_token_is_not_trusted(self):
        with self.client(lambda request: httpx.Response(401, json={"message": "private upstream detail"})) as client:
            response = client.post("/v1/budget-forecast", json=BODY, headers=AUTH)
        self.assertEqual(response.status_code, 401)
        self.assertNotIn("private upstream detail", response.text)

    def test_no_budgets_returns_valid_empty_response_without_loading_transactions(self):
        def handler(request):
            if request.url.path == "/auth/v1/user":
                return httpx.Response(200, json={"id": USER_ID})
            self.assertTrue(request.url.path.endswith("budgets"))
            return reply([])
        with self.client(handler) as client:
            response = client.post("/v1/budget-forecast", json=BODY, headers=AUTH)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["categories"], [])
        self.assertEqual(response.json()["month"], BODY["month"])
        self.assertEqual(response.json()["asOf"], BODY["asOf"])

    def test_user_identity_comes_from_verified_token_and_rls_token_is_forwarded(self):
        calls = []
        def handler(request):
            calls.append(request)
            self.assertEqual(request.headers["authorization"], AUTH["Authorization"])
            self.assertEqual(request.headers["apikey"], SETTINGS.publishable_key)
            if request.url.path == "/auth/v1/user":
                return httpx.Response(200, json={"id": USER_ID})
            self.assertEqual(request.url.params["user_id"], "eq." + USER_ID)
            self.assertNotIn("description", request.url.params["select"])
            if request.url.path.endswith("budgets"):
                return reply([{"id": "b1", "category_id": "food", "amount": 1000,
                               "category": {"name": "Food"}}])
            self.assertEqual(request.url.params["type"], "eq.expense")
            self.assertEqual(request.url.params.get_list("transaction_date"), ["gte.2026-04-24", "lte.2026-10-21"])
            return reply([])
        with self.client(handler) as client:
            response = client.post("/v1/budget-forecast", json=BODY, headers=AUTH)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["source"], "prediction-service")
        self.assertEqual(response.json()["categories"][0]["method"], "budget-only")
        self.assertEqual(len(calls), 3)

    def test_cannot_choose_another_user_or_historical_forecast(self):
        with self.client(lambda request: self.fail("Unexpected upstream request")) as client:
            self.assertEqual(client.post("/v1/budget-forecast", json={**BODY, "userId": USER_ID}, headers=AUTH).status_code, 422)
            self.assertEqual(client.post("/v1/budget-forecast", json={**BODY, "asOf": "2025-10-21"}, headers=AUTH).status_code, 422)
            self.assertEqual(client.post("/v1/budget-forecast", json={**BODY, "month": "2026-11"}, headers=AUTH).status_code, 422)

    def test_incomplete_history_is_rejected(self):
        def handler(request):
            if request.url.path == "/auth/v1/user":
                return httpx.Response(200, json={"id": USER_ID})
            if request.url.path.endswith("budgets"):
                return reply([{"id": "b1", "category_id": "food", "amount": 1000}])
            return reply([], total=10001)
        with self.client(handler) as client:
            response = client.post("/v1/budget-forecast", json=BODY, headers=AUTH)
        self.assertEqual(response.status_code, 422)
        self.assertNotIn("categories", response.json())

    def test_countless_page_is_rejected_rather_than_silently_truncated(self):
        def handler(request):
            if request.url.path == "/auth/v1/user":
                return httpx.Response(200, json={"id": USER_ID})
            return httpx.Response(200, json=[])
        with self.client(handler) as client:
            response = client.post("/v1/budget-forecast", json=BODY, headers=AUTH)
        self.assertEqual(response.status_code, 503)

    def test_pagination_follows_exact_count_even_for_small_server_pages(self):
        def handler(request):
            if request.url.path == "/auth/v1/user":
                return httpx.Response(200, json={"id": USER_ID})
            if request.headers["range"].startswith("0-"):
                return reply([{"id": "b1", "category_id": "food", "amount": 1000}], total=2)
            self.assertEqual(request.headers["range"], "1-1000")
            return reply([{"id": "b2", "category_id": "transport", "amount": 50}], total=2)
        # Empty expense results after budgets have been paginated.
        def paginated_handler(request):
            if request.url.path.endswith("transactions"):
                return reply([])
            return handler(request)
        with self.client(paginated_handler) as client:
            response = client.post("/v1/budget-forecast", json=BODY, headers=AUTH)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()["categories"]), 2)

    def test_cors_allows_only_configured_origins(self):
        with self.client(lambda request: None) as client:
            allowed = client.options("/v1/budget-forecast", headers={
                "Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization,content-type"})
            forbidden = client.options("/v1/budget-forecast", headers={
                "Origin": "https://unknown.example", "Access-Control-Request-Method": "POST"})
        self.assertEqual(allowed.headers["access-control-allow-origin"], "http://localhost:5173")
        self.assertNotIn("access-control-allow-origin", forbidden.headers)

    def test_secret_and_legacy_service_role_keys_are_rejected(self):
        payload = base64.urlsafe_b64encode(json.dumps({"role": "service_role"}).encode()).decode().rstrip("=")
        for key in ("sb_secret_test", f"header.{payload}.signature"):
            with self.subTest(key=key), self.assertRaises(ValueError):
                Settings("https://example.supabase.co", key).validate()

    def test_health_does_not_report_ready_with_missing_configuration(self):
        with self.client(lambda request: None, Settings("", "")) as client:
            self.assertEqual(client.get("/health").status_code, 503)


if __name__ == "__main__":
    unittest.main()
