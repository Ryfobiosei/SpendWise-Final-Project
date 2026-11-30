"""Authenticated HTTP boundary for SpendWise forecasts.

Tokens are verified by Supabase and forwarded to its REST API. Every query runs
with the caller's RLS permissions. Raw records and tokens are never persisted.
"""

from __future__ import annotations

import base64
import json
import os
import threading
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urlparse
from uuid import UUID

import httpx
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field

from .forecasting import HISTORY_DAYS, build_forecast

PAGE_SIZE = 1000
MAX_TRANSACTIONS = 10000


@dataclass(frozen=True)
class Settings:
    supabase_url: str
    publishable_key: str
    allowed_origins: tuple[str, ...] = ()

    @classmethod
    def from_environment(cls) -> "Settings":
        url = os.environ.get("SUPABASE_URL", "").rstrip("/")
        key = os.environ.get("SUPABASE_PUBLISHABLE_KEY", "")
        origins = tuple(origin.strip() for origin in
                        os.environ.get("PREDICTION_ALLOWED_ORIGINS", "").split(",") if origin.strip())
        return cls(url, key, origins)

    def validate(self) -> None:
        parsed = urlparse(self.supabase_url)
        if (not parsed.netloc or parsed.username or parsed.password or parsed.query
                or parsed.fragment or parsed.path not in ("", "/")
                or (parsed.scheme != "https" and not
                    (parsed.scheme == "http" and parsed.hostname in ("localhost", "127.0.0.1", "::1")))):
            raise ValueError("Set SUPABASE_URL to an HTTPS project URL (or local development URL).")
        if not self.publishable_key or self.publishable_key.startswith("sb_secret_"):
            raise ValueError("Use the Supabase public publishable key, never a secret key.")
        if self.publishable_key.count(".") == 2:
            try:
                encoded = self.publishable_key.split(".")[1]
                claims = json.loads(base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)))
            except (ValueError, TypeError):
                raise ValueError("The Supabase public key is invalid.") from None
            if not isinstance(claims, dict) or claims.get("role") != "anon":
                raise ValueError("Legacy Supabase keys must have the anon role.")
        elif not self.publishable_key.startswith("sb_publishable_"):
            raise ValueError("Use a Supabase public publishable key or legacy anon key.")
        for origin in self.allowed_origins:
            parsed_origin = urlparse(origin)
            if (origin == "*" or parsed_origin.scheme not in ("http", "https")
                    or not parsed_origin.netloc or parsed_origin.path
                    or parsed_origin.query or parsed_origin.fragment):
                raise ValueError("Allowed origins must be exact HTTP(S) origins without paths.")


class ForecastRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    month: str = Field(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    asOf: date


class SupabaseData:
    def __init__(self, client: httpx.Client):
        self.client = client

    def _get(self, path: str, **kwargs) -> httpx.Response:
        try:
            response = self.client.get(path, **kwargs)
        except httpx.HTTPError:
            raise HTTPException(503, "Financial records are temporarily unavailable.") from None
        if response.status_code in (401, 403):
            raise HTTPException(401, "Sign in again to load your spending forecast.")
        if response.status_code not in (200, 206):
            raise HTTPException(503, "Financial records are temporarily unavailable.")
        return response

    @staticmethod
    def _json(response: httpx.Response):
        try:
            return response.json()
        except (ValueError, TypeError):
            raise HTTPException(503, "Financial records could not be read.") from None

    def user_id(self) -> str:
        user = self._json(self._get("/auth/v1/user"))
        try:
            return str(UUID(user["id"]))
        except (ValueError, TypeError, KeyError):
            raise HTTPException(401, "Sign in again to load your spending forecast.") from None

    def rows(self, table: str, params: list[tuple[str, str]], max_rows: int) -> list[dict]:
        rows = []
        while True:
            response = self._get("/rest/v1/" + table, params=params,
                                 headers={"Range": f"{len(rows)}-{len(rows) + PAGE_SIZE - 1}",
                                          "Prefer": "count=exact"})
            page = self._json(response)
            if not isinstance(page, list):
                raise HTTPException(503, "Financial records could not be read.")
            rows.extend(page)
            # Exact counts avoid quietly treating a server-imposed page size as
            # the end of the data. Incomplete histories must never be forecast.
            content_range = response.headers.get("content-range", "")
            try:
                total = int(content_range.rsplit("/", 1)[1])
            except (ValueError, IndexError):
                raise HTTPException(503, "The complete spending history could not be verified.") from None
            if total < len(rows):
                raise HTTPException(503, "The complete spending history could not be verified.")
            if total > max_rows or len(rows) > max_rows:
                raise HTTPException(422, "This account has more records than this forecast can process.")
            if len(rows) >= total:
                return rows
            if not page:
                raise HTTPException(503, "The complete spending history could not be loaded.")


def create_app(settings: Settings | None = None, transport=None, today=None) -> FastAPI:
    config = settings or Settings.from_environment()
    service = FastAPI(title="SpendWise predictions", version="1.0.0",
                      docs_url=None, redoc_url=None, openapi_url=None)
    service.add_middleware(CORSMiddleware, allow_origins=list(config.allowed_origins),
                           allow_credentials=False, allow_methods=["POST", "GET"],
                           allow_headers=["Authorization", "Content-Type"])
    # Training is bounded per process and never cached across accounts.
    training_slots = threading.BoundedSemaphore(2)

    @service.get("/health")
    def health():
        try:
            config.validate()
        except ValueError:
            raise HTTPException(503, "Prediction service configuration is incomplete.") from None
        return {"status": "ok"}

    @service.post("/v1/budget-forecast")
    def budget_forecast(body: ForecastRequest, authorization: str | None = Header(default=None)):
        if not authorization or not authorization.startswith("Bearer ") or not authorization[7:].strip():
            raise HTTPException(401, "Sign in to load your spending forecast.")
        try:
            config.validate()
        except ValueError:
            raise HTTPException(503, "Prediction service configuration is incomplete.") from None
        utc_today = today() if today else datetime.now(timezone.utc).date()
        if abs((body.asOf - utc_today).days) > 1 or body.month != body.asOf.strftime("%Y-%m"):
            raise HTTPException(422, "Forecasts are available only for the current local month and day.")
        if not training_slots.acquire(blocking=False):
            raise HTTPException(429, "Predictions are busy. Please try again shortly.")
        try:
            with httpx.Client(base_url=config.supabase_url, transport=transport, timeout=10,
                              follow_redirects=False, headers={"apikey": config.publishable_key,
                              "Authorization": authorization}) as client:
                records = SupabaseData(client)
                user_id = records.user_id()
                budgets = records.rows("budgets", [
                    ("select", "id,category_id,amount,category:categories!budgets_category_matches_owner_and_type(name)"),
                    ("user_id", "eq." + user_id), ("budget_month", "eq." + body.month + "-01"),
                    ("order", "id.asc"),
                ], max_rows=1000)
                if not budgets:
                    return build_forecast([], [], body.asOf)
                transactions = records.rows("transactions", [
                    ("select", "id,category_id,amount,transaction_date"),
                    ("user_id", "eq." + user_id), ("type", "eq.expense"),
                    ("transaction_date", "gte." + (body.asOf - timedelta(days=HISTORY_DAYS)).isoformat()),
                    ("transaction_date", "lte." + body.asOf.isoformat()),
                    ("order", "transaction_date.asc,id.asc"),
                ], max_rows=MAX_TRANSACTIONS)
            try:
                return build_forecast(budgets, transactions, body.asOf)
            except (ValueError, KeyError, TypeError, OverflowError):
                raise HTTPException(503, "A spending forecast could not be calculated from these records.") from None
        finally:
            training_slots.release()

    return service


app = create_app()
