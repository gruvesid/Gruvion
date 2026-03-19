"""
Pulse Routes — FastAPI integration tests
Tests all Pulse API endpoints using the TestClient (no real LLM calls).
Covers: /extract-signals, /sentiment, /component/run, /chat, /index, /generate-summary
"""
import sys
from pathlib import Path
from unittest.mock import patch, AsyncMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.api.pulse_routes import router

# ─── App setup ────────────────────────────────────────────────────────────────

app = FastAPI()
app.include_router(router, prefix="/pulse")

client = TestClient(app)


# ─── /extract-signals ─────────────────────────────────────────────────────────

class TestExtractSignalsEndpoint:

    def test_empty_text_returns_empty_signals(self):
        r = client.post("/pulse/extract-signals", json={"text": ""})
        assert r.status_code == 200
        assert r.json()["signals"] == []

    def test_returns_200_with_signal_list(self):
        r = client.post("/pulse/extract-signals", json={"text": "This is urgent."})
        assert r.status_code == 200
        data = r.json()
        assert "signals" in data
        assert isinstance(data["signals"], list)

    def test_detects_escalation_from_urgent(self):
        r = client.post("/pulse/extract-signals", json={"text": "Urgent: system is down."})
        signals = r.json()["signals"]
        assert any(s["signal_type"] == "escalation" and s["subtype"] == "urgent" for s in signals)

    def test_detects_appreciation(self):
        r = client.post("/pulse/extract-signals", json={"text": "Thank you for the excellent work."})
        signals = r.json()["signals"]
        assert any(s["signal_type"] == "appreciation" for s in signals)

    def test_detects_risk_budget(self):
        r = client.post("/pulse/extract-signals", json={"text": "We are facing a budget overrun."})
        signals = r.json()["signals"]
        assert any(s["signal_type"] == "risk" and s["subtype"] == "budget" for s in signals)

    def test_signal_fields_present(self):
        r = client.post("/pulse/extract-signals", json={"text": "Project is blocked."})
        signals = r.json()["signals"]
        assert len(signals) > 0
        s = signals[0]
        assert "signal_type" in s
        assert "subtype" in s
        assert "confidence" in s
        assert "snippet" in s
        assert "raw_span" in s

    def test_use_llm_false_no_llm_call(self):
        """use_llm=False should never call LLM even when text has no rule match."""
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = client.post("/pulse/extract-signals", json={"text": "Some neutral text.", "use_llm": False})
        assert r.status_code == 200
        assert r.json()["signals"] == []

    def test_use_llm_true_no_client_returns_empty(self):
        """use_llm=True but no LLM client configured → returns empty, no crash."""
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = client.post("/pulse/extract-signals", json={"text": "Some ambiguous text.", "use_llm": True})
        assert r.status_code == 200
        assert isinstance(r.json()["signals"], list)

    def test_default_use_llm_is_false(self):
        """Default request without use_llm should work (defaults False)."""
        r = client.post("/pulse/extract-signals", json={"text": "urgent project issue"})
        assert r.status_code == 200

    def test_multiple_signals_in_one_text(self):
        r = client.post("/pulse/extract-signals", json={
            "text": "Blocked and behind schedule. Thank you for your help. Budget overrun expected."
        })
        signals = r.json()["signals"]
        types = {s["signal_type"] for s in signals}
        assert "escalation" in types
        assert "appreciation" in types
        assert "risk" in types


# ─── /sentiment ───────────────────────────────────────────────────────────────

class TestSentimentEndpoint:

    def test_empty_text_returns_neutral(self):
        r = client.post("/pulse/sentiment", json={"text": ""})
        assert r.status_code == 200
        data = r.json()
        assert data["score"] == 0.0
        assert data["label"] == "neutral"

    def test_positive_text_returns_positive(self):
        r = client.post("/pulse/sentiment", json={
            "text": "Great excellent work thanks appreciate success happy resolved fixed."
        })
        data = r.json()
        assert data["label"] == "positive"
        assert data["score"] > 0

    def test_negative_text_returns_negative(self):
        r = client.post("/pulse/sentiment", json={
            "text": "Bad failed urgent critical blocked delayed issue problem concern worried unhappy."
        })
        data = r.json()
        assert data["label"] == "negative"
        assert data["score"] < 0

    def test_neutral_text(self):
        r = client.post("/pulse/sentiment", json={"text": "Please send the document by end of day."})
        assert r.json()["label"] == "neutral"

    def test_score_bounded(self):
        very_positive = " ".join(["great excellent thanks appreciate"] * 20)
        r = client.post("/pulse/sentiment", json={"text": very_positive})
        assert -1.0 <= r.json()["score"] <= 1.0

    def test_returns_score_and_label_keys(self):
        r = client.post("/pulse/sentiment", json={"text": "test"})
        assert r.status_code == 200
        data = r.json()
        assert "score" in data
        assert "label" in data

    def test_label_valid_values(self):
        for text in ["Great excellent!", "Bad failed critical.", "Neutral sentence."]:
            r = client.post("/pulse/sentiment", json={"text": text})
            assert r.json()["label"] in ("positive", "negative", "neutral")


# ─── /component/run ───────────────────────────────────────────────────────────

class TestComponentRunEndpoint:

    def _post(self, payload: dict):
        return client.post("/pulse/component/run", json=payload)

    def _base_payload(self, comp_type: str = "kpi", prompt: str = "How many escalations?"):
        return {
            "prompt": prompt,
            "component_type": comp_type,
            "project_name": "Test Project",
            "context": {
                "signal_counts": {"escalation": 5, "appreciation": 2, "risk": 1},
                "health_score": "amber",
                "health_score_numeric": 65.0,
                "avg_sentiment": -0.2,
                "email_count": 30,
                "escalation_snippets": ["Delivery is delayed.", "Client escalated."],
            },
        }

    def test_kpi_fallback_returns_correct_shape(self):
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = self._post(self._base_payload("kpi", "How many escalations?"))
        assert r.status_code == 200
        data = r.json()
        assert data["type"] == "kpi"
        assert "value" in data["data"]
        assert "label" in data["data"]

    def test_text_fallback_returns_content(self):
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = self._post(self._base_payload("text", "Summarize project status."))
        assert r.status_code == 200
        data = r.json()
        assert data["type"] == "text"
        assert "content" in data["data"]

    def test_table_fallback_returns_columns_and_rows(self):
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = self._post(self._base_payload("table", "Show signal breakdown table."))
        assert r.status_code == 200
        data = r.json()
        assert data["type"] == "table"
        assert "columns" in data["data"]
        assert "rows" in data["data"]

    def test_chart_fallback_returns_chart_data(self):
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = self._post(self._base_payload("chart", "Show signal chart."))
        assert r.status_code == 200
        data = r.json()
        assert data["type"] == "chart"
        assert "chart_type" in data["data"]
        assert "labels" in data["data"]

    def test_unknown_component_type_falls_back_to_text(self):
        payload = self._base_payload("divider", "Show divider")
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = self._post(payload)
        assert r.status_code == 200
        # Unrecognized type handled gracefully
        assert "type" in r.json()

    def test_kpi_escalation_value_matches_context(self):
        payload = self._base_payload("kpi", "How many escalations?")
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = self._post(payload)
        assert r.status_code == 200
        assert r.json()["data"]["value"] == 5

    def test_kpi_email_count(self):
        payload = self._base_payload("kpi", "Total email count?")
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = self._post(payload)
        assert r.status_code == 200
        assert r.json()["data"]["value"] == 30

    def test_kpi_sentiment_prompt(self):
        payload = self._base_payload("kpi", "What is the sentiment score?")
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = self._post(payload)
        assert r.status_code == 200
        data = r.json()["data"]
        assert "value" in data

    def test_none_health_score_numeric_does_not_crash(self):
        """Regression: health_score_numeric=None must not raise TypeError."""
        payload = {
            "prompt": "Project status?",
            "component_type": "text",
            "project_name": "TestProj",
            "context": {
                "health_score": "green",
                "health_score_numeric": None,
                "email_count": 10,
                "signal_counts": {},
                "escalation_snippets": [],
            },
        }
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = self._post(payload)
        assert r.status_code == 200

    def test_empty_context_does_not_crash(self):
        payload = {
            "prompt": "Any escalations?",
            "component_type": "kpi",
            "project_name": "",
            "context": {},
        }
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = self._post(payload)
        assert r.status_code == 200


# ─── /chat ────────────────────────────────────────────────────────────────────

class TestChatEndpoint:

    def _emails(self):
        return [
            {
                "subject": "Urgent: Delivery blocked",
                "body": "We are blocked waiting on client approval.",
                "sender": "pm@example.com",
                "received_at": "2026-03-01",
                "signals": "escalation:blocked",
            },
            {
                "subject": "Great work!",
                "body": "Thank you for the excellent delivery.",
                "sender": "exec@example.com",
                "received_at": "2026-03-02",
                "signals": "appreciation:thank",
            },
        ]

    def test_empty_query_returns_400(self):
        r = client.post("/pulse/chat", json={
            "project_id": "proj-1",
            "query": "",
            "context_emails": [],
        })
        assert r.status_code == 400
        assert "query" in r.json()["detail"].lower()

    def test_whitespace_query_returns_400(self):
        r = client.post("/pulse/chat", json={
            "project_id": "proj-1",
            "query": "   ",
            "context_emails": [],
        })
        assert r.status_code == 400

    def test_fallback_returns_answer_string(self):
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = client.post("/pulse/chat", json={
                "project_id": "proj-1",
                "project_name": "Test",
                "query": "Any escalations?",
                "context_emails": self._emails(),
            })
        assert r.status_code == 200
        data = r.json()
        assert "answer" in data
        assert isinstance(data["answer"], str)
        assert len(data["answer"]) > 0

    def test_fallback_finds_escalation_keyword(self):
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = client.post("/pulse/chat", json={
                "project_id": "proj-1",
                "query": "any escalations?",
                "context_emails": self._emails(),
            })
        answer = r.json()["answer"].lower()
        assert "escalation" in answer or "found" in answer

    def test_fallback_no_escalations_message(self):
        clean_emails = [
            {"subject": "Meeting notes", "body": "Discussed roadmap.", "sender": "a@b.com", "received_at": "2026-03-01", "signals": ""}
        ]
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = client.post("/pulse/chat", json={
                "project_id": "proj-1",
                "query": "any escalations?",
                "context_emails": clean_emails,
            })
        answer = r.json()["answer"].lower()
        assert "no escalation" in answer

    def test_fallback_risk_query(self):
        risk_emails = [
            {"subject": "Budget concern", "body": "over budget", "sender": "a@b.com", "received_at": "2026-03-01", "signals": "risk:budget"}
        ]
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = client.post("/pulse/chat", json={
                "project_id": "proj-1",
                "query": "what risks are there?",
                "context_emails": risk_emails,
            })
        assert r.status_code == 200
        assert "answer" in r.json()

    def test_fallback_sources_field_present(self):
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = client.post("/pulse/chat", json={
                "project_id": "proj-1",
                "query": "summarize",
                "context_emails": self._emails(),
            })
        data = r.json()
        assert "sources" in data
        assert isinstance(data["sources"], list)

    def test_fallback_usage_field_is_none(self):
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = client.post("/pulse/chat", json={
                "project_id": "proj-1",
                "query": "summarize",
                "context_emails": [],
            })
        assert r.json()["usage"] is None

    def test_empty_context_emails_fallback(self):
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = client.post("/pulse/chat", json={
                "project_id": "proj-1",
                "query": "any escalations?",
                "context_emails": [],
            })
        assert r.status_code == 200
        # "0" or "no escalation" in answer
        answer = r.json()["answer"].lower()
        assert "0" in answer or "no escalation" in answer

    def test_conversation_history_accepted(self):
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = client.post("/pulse/chat", json={
                "project_id": "proj-1",
                "query": "What about risks?",
                "history": [
                    {"role": "user", "content": "Any escalations?"},
                    {"role": "assistant", "content": "Found 2 escalation signals."},
                ],
                "context_emails": self._emails(),
            })
        assert r.status_code == 200


# ─── /index ───────────────────────────────────────────────────────────────────

class TestIndexEndpoint:

    def test_empty_emails_returns_zero_indexed(self):
        r = client.post("/pulse/index", json={
            "project_id": "proj-1",
            "emails": [],
        })
        assert r.status_code == 200
        data = r.json()
        assert data["indexed"] == 0

    def test_vector_store_unavailable_still_returns_count(self):
        """When Qdrant is not available, index endpoint returns graceful response."""
        emails = [
            {"id": "e1", "subject": "Test", "body": "Body text", "sender": "a@b.com", "received_at": "2026-03-01"},
        ]
        with patch("app.services.vectorstore.get_store_for_request", side_effect=Exception("Qdrant unavailable")):
            r = client.post("/pulse/index", json={"project_id": "proj-1", "emails": emails})
        assert r.status_code == 200
        data = r.json()
        assert data["indexed"] == 1
        assert "note" in data or "collection" in data

    def test_returns_indexed_count_on_success(self):
        emails = [
            {"id": f"e{i}", "subject": f"Email {i}", "body": f"Body {i}", "sender": "a@b.com", "received_at": "2026-03-01"}
            for i in range(3)
        ]
        mock_store = type("S", (), {
            "ensure_collection": lambda *a, **kw: None,
            "upsert_texts": lambda *a, **kw: None,
        })()
        with patch("app.services.vectorstore.get_store_for_request", return_value=mock_store):
            r = client.post("/pulse/index", json={"project_id": "proj-1", "emails": emails})
        assert r.status_code == 200
        assert r.json()["indexed"] == 3

    def test_collection_name_contains_project_id(self):
        emails = [{"id": "e1", "subject": "S", "body": "B", "sender": "x@y.com", "received_at": "2026-03-01"}]
        mock_store = type("S", (), {
            "ensure_collection": lambda *a, **kw: None,
            "upsert_texts": lambda *a, **kw: None,
        })()
        with patch("app.services.vectorstore.get_store_for_request", return_value=mock_store):
            r = client.post("/pulse/index", json={"project_id": "my-proj-xyz", "emails": emails})
        assert "my-proj-xyz" in r.json()["collection"]


# ─── /generate-summary ────────────────────────────────────────────────────────

class TestGenerateSummaryEndpoint:

    def _base_payload(self):
        return {
            "project_name": "Acme Q1 Project",
            "period_start": "2026-01-01",
            "period_end": "2026-03-31",
            "signal_counts": {"escalation": 4, "appreciation": 3, "risk": 2},
            "avg_sentiment": -0.1,
            "health_score": "amber",
            "health_factors": {"escalation": 0.4, "sentiment": -0.2},
            "top_escalation_snippets": ["Delivery is delayed.", "Budget overrun expected."],
            "sample_appreciation_snippets": ["Great job on the release!"],
        }

    def test_no_llm_returns_503(self):
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = client.post("/pulse/generate-summary", json=self._base_payload())
        assert r.status_code == 503
        assert "LLM" in r.json()["detail"]

    def test_missing_required_fields_returns_422(self):
        r = client.post("/pulse/generate-summary", json={})
        assert r.status_code == 422

    def test_minimal_required_fields_accepted(self):
        with patch("app.services.llm_client.get_llm_client", return_value=None):
            r = client.post("/pulse/generate-summary", json={
                "project_name": "Test",
                "period_start": "2026-01-01",
                "period_end": "2026-03-31",
                "signal_counts": {"escalation": 1},
            })
        # No LLM → 503, but request shape is valid (not 422)
        assert r.status_code == 503
