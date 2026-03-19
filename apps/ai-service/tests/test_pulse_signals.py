"""
Pulse Signal Extractor & Sentiment — Python unit tests
Tests pure functions: _extract_signals, _analyze_sentiment,
_chat_fallback, _build_context_text (including the None-safety fix).
"""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.api.pulse_routes import (
    _extract_signals,
    _analyze_sentiment,
    _chat_fallback,
    _build_context_text,
    EmailContext,
    ComponentContext,
)


# ─── _extract_signals ─────────────────────────────────────────────────────────

class TestExtractSignals:

    # ── Edge cases ──

    def test_empty_string_returns_empty_list(self):
        assert _extract_signals("") == []

    def test_none_input_returns_empty_list(self):
        assert _extract_signals(None) == []

    def test_non_string_returns_empty_list(self):
        assert _extract_signals(42) == []  # type: ignore

    def test_clean_neutral_text_returns_no_signals(self):
        result = _extract_signals("Hello, please review the document by end of day.")
        assert result == []

    # ── Escalation subtypes ──

    def test_detects_escalation_urgent(self):
        result = _extract_signals("This is urgent and needs immediate action.")
        types = [(s["signal_type"], s["subtype"]) for s in result]
        assert ("escalation", "urgent") in types

    def test_detects_escalation_urgent_from_asap(self):
        result = _extract_signals("Please respond asap.")
        subtypes = [s["subtype"] for s in result]
        assert "urgent" in subtypes

    def test_detects_escalation_delay(self):
        result = _extract_signals("The project is delayed and behind schedule.")
        types = [(s["signal_type"], s["subtype"]) for s in result]
        assert ("escalation", "delay") in types

    def test_detects_escalation_blocked(self):
        result = _extract_signals("We are blocked waiting on approval.")
        subtypes = [s["subtype"] for s in result]
        assert "blocked" in subtypes

    def test_detects_escalation_blocked_from_stuck(self):
        result = _extract_signals("Development is stuck on this dependency.")
        subtypes = [s["subtype"] for s in result]
        assert "blocked" in subtypes

    def test_detects_escalation_issue(self):
        result = _extract_signals("There is a critical issue in production.")
        subtypes = [s["subtype"] for s in result]
        assert "issue" in subtypes

    def test_detects_escalation_missed_deadline_from_overdue(self):
        result = _extract_signals("The deliverable is overdue by two weeks.")
        subtypes = [s["subtype"] for s in result]
        assert "missed_deadline" in subtypes

    def test_detects_escalation_missed_deadline_direct(self):
        result = _extract_signals("Team missed deadline on Phase 2 delivery.")
        subtypes = [s["subtype"] for s in result]
        assert "missed_deadline" in subtypes

    # ── Appreciation subtypes ──

    def test_detects_appreciation_thank_you(self):
        result = _extract_signals("Thank you for the excellent delivery.")
        types = [(s["signal_type"], s["subtype"]) for s in result]
        assert ("appreciation", "thank") in types

    def test_detects_appreciation_from_grateful(self):
        result = _extract_signals("We are grateful for your support.")
        subtypes = [s["subtype"] for s in result]
        assert "thank" in subtypes

    def test_detects_appreciation_positive_great_job(self):
        result = _extract_signals("Great job on the release!")
        subtypes = [s["subtype"] for s in result]
        assert "positive" in subtypes

    def test_detects_appreciation_positive_excellent(self):
        result = _extract_signals("Excellent work by the team this sprint.")
        subtypes = [s["subtype"] for s in result]
        assert "positive" in subtypes

    def test_detects_appreciation_positive_well_done(self):
        result = _extract_signals("Well done to everyone involved!")
        subtypes = [s["subtype"] for s in result]
        assert "positive" in subtypes

    # ── Risk subtypes ──

    def test_detects_risk_budget_overrun(self):
        result = _extract_signals("We are facing a budget overrun this quarter.")
        types = [(s["signal_type"], s["subtype"]) for s in result]
        assert ("risk", "budget") in types

    def test_detects_risk_over_budget(self):
        result = _extract_signals("The project is over budget by 30 percent.")
        subtypes = [s["subtype"] for s in result]
        assert "budget" in subtypes

    def test_detects_risk_change_request(self):
        result = _extract_signals("Client submitted a change request for additional scope.")
        subtypes = [s["subtype"] for s in result]
        assert "change_request" in subtypes

    def test_detects_risk_scope_creep(self):
        result = _extract_signals("There is significant scope creep happening.")
        subtypes = [s["subtype"] for s in result]
        assert "change_request" in subtypes

    def test_detects_risk_resource_shortage(self):
        result = _extract_signals("We have a resource shortage in Q2.")
        subtypes = [s["subtype"] for s in result]
        assert "resource" in subtypes

    def test_detects_risk_understaffed(self):
        result = _extract_signals("The team is understaffed for this sprint.")
        subtypes = [s["subtype"] for s in result]
        assert "resource" in subtypes

    # ── Signal structure ──

    def test_each_signal_has_required_fields(self):
        result = _extract_signals("This is urgent.")
        assert len(result) > 0
        sig = result[0]
        assert "signal_type" in sig
        assert "subtype" in sig
        assert "confidence" in sig
        assert "snippet" in sig
        assert "raw_span" in sig

    def test_confidence_is_float_between_0_and_1(self):
        result = _extract_signals("urgent issue, thank you, budget overrun")
        for sig in result:
            assert isinstance(sig["confidence"], float)
            assert 0.0 <= sig["confidence"] <= 1.0

    def test_snippet_length_bounded_to_200_chars(self):
        long_text = "urgent " + "x" * 500
        result = _extract_signals(long_text)
        for sig in result:
            assert len(sig["snippet"]) <= 200

    def test_raw_span_matches_keyword(self):
        result = _extract_signals("The issue needs resolving.")
        sig = next((s for s in result if s["subtype"] == "issue"), None)
        assert sig is not None
        assert sig["raw_span"].lower() == "issue"

    # ── Case insensitivity ──

    def test_case_insensitive_for_all_keywords(self):
        result = _extract_signals("URGENT: System is BLOCKED. THANK YOU for reporting.")
        subtypes = [s["subtype"] for s in result]
        assert "urgent" in subtypes
        assert "blocked" in subtypes
        assert "thank" in subtypes

    # ── Deduplication ──

    def test_deduplicates_same_keyword_same_position(self):
        # Same keyword-subtype-snippet key should not duplicate
        result = _extract_signals("This is urgent.")
        urgent_sigs = [s for s in result if s["subtype"] == "urgent"]
        # Should be exactly one (or a small bounded number for slight position offsets)
        assert len(urgent_sigs) >= 1
        assert len(urgent_sigs) <= 3  # reasonable deduplication

    # ── Multi-signal detection ──

    def test_detects_multiple_signal_types_in_one_email(self):
        text = "The project is blocked (urgent), but thank you for your support. Budget overrun expected."
        result = _extract_signals(text)
        all_types = {s["signal_type"] for s in result}
        assert "escalation" in all_types
        assert "appreciation" in all_types
        assert "risk" in all_types

    def test_appreciation_confidence_is_highest(self):
        # thank confidence is 0.95 — should be highest
        result = _extract_signals("Thank you for your work.")
        thank_sigs = [s for s in result if s["subtype"] == "thank"]
        assert any(s["confidence"] == 0.95 for s in thank_sigs)


# ─── _analyze_sentiment ───────────────────────────────────────────────────────

class TestAnalyzeSentiment:

    def test_empty_string_returns_neutral(self):
        result = _analyze_sentiment("")
        assert result["score"] == 0.0
        assert result["label"] == "neutral"

    def test_none_returns_neutral(self):
        result = _analyze_sentiment(None)
        assert result["score"] == 0.0
        assert result["label"] == "neutral"

    def test_positive_text_returns_positive_label(self):
        result = _analyze_sentiment(
            "Great excellent work thanks appreciate success happy resolved fixed good positive."
        )
        assert result["label"] == "positive"
        assert result["score"] > 0

    def test_negative_text_returns_negative_label(self):
        result = _analyze_sentiment(
            "Bad failed urgent critical blocked delayed issue problem concern worried unhappy disappoint."
        )
        assert result["label"] == "negative"
        assert result["score"] < 0

    def test_neutral_text_returns_neutral_label(self):
        result = _analyze_sentiment("Please send the document by end of day.")
        assert result["label"] == "neutral"

    def test_score_bounded_between_minus_one_and_one(self):
        very_positive = " ".join(["great excellent thanks appreciate"] * 20)
        very_negative = " ".join(["bad failed urgent critical blocked"] * 20)
        assert _analyze_sentiment(very_positive)["score"] <= 1.0
        assert _analyze_sentiment(very_negative)["score"] >= -1.0

    def test_positive_score_greater_than_negative(self):
        pos = _analyze_sentiment("excellent work, thanks, great success")
        neg = _analyze_sentiment("bad failure, urgent problem, critical issue blocked")
        assert pos["score"] > neg["score"]

    def test_score_is_rounded_to_4_decimal_places(self):
        result = _analyze_sentiment("Thanks for the great work despite the critical issue.")
        assert result["score"] == round(result["score"], 4)

    def test_score_is_float(self):
        result = _analyze_sentiment("Some text here.")
        assert isinstance(result["score"], float)

    def test_label_is_one_of_valid_values(self):
        for text in ["Great excellent work!", "Bad failed critical issue.", "Neutral text."]:
            result = _analyze_sentiment(text)
            assert result["label"] in ("positive", "negative", "neutral")


# ─── _chat_fallback ───────────────────────────────────────────────────────────

class TestChatFallback:

    def setup_method(self):
        self.emails_with_signals = [
            EmailContext(
                subject="Urgent: System down",
                body="critical problem",
                sender="client@example.com",
                received_at="2026-03-01",
                signals="escalation:urgent",
            ),
            EmailContext(
                subject="Budget concerns",
                body="over budget",
                sender="pm@example.com",
                received_at="2026-03-02",
                signals="risk:budget",
            ),
            EmailContext(
                subject="Great work!",
                body="thank you so much",
                sender="exec@example.com",
                received_at="2026-03-03",
                signals="appreciation:thank",
            ),
        ]
        self.clean_emails = [
            EmailContext(
                subject="Meeting notes",
                body="Discussed Q1 roadmap",
                sender="a@b.com",
                received_at="2026-03-01",
                signals="",
            )
        ]

    def test_escalation_query_finds_escalation_emails(self):
        result = _chat_fallback("any escalations?", self.emails_with_signals)
        assert "escalation" in result.lower()
        assert "found" in result.lower()

    def test_no_escalations_returns_not_found_message(self):
        result = _chat_fallback("any escalations?", self.clean_emails)
        assert "no escalation" in result.lower()

    def test_risk_query_finds_risk_emails(self):
        result = _chat_fallback("what risks do we have?", self.emails_with_signals)
        assert "risk" in result.lower()

    def test_no_risks_returns_not_found_message(self):
        result = _chat_fallback("what risks?", self.clean_emails)
        assert "no risk" in result.lower()

    def test_appreciation_query_finds_positive_signals(self):
        result = _chat_fallback("any positive feedback or appreciation?", self.emails_with_signals)
        assert "appreciation" in result.lower() or "found" in result.lower()

    def test_no_appreciation_returns_not_found_message(self):
        result = _chat_fallback("any appreciation?", self.clean_emails)
        assert "no appreciation" in result.lower()

    def test_unknown_query_returns_email_count(self):
        result = _chat_fallback("what is the project status?", self.emails_with_signals)
        assert str(len(self.emails_with_signals)) in result

    def test_empty_emails_list(self):
        result = _chat_fallback("any escalations?", [])
        assert "0" in result or "no escalation" in result.lower()

    def test_returns_string(self):
        result = _chat_fallback("random query", self.emails_with_signals)
        assert isinstance(result, str)
        assert len(result) > 0


# ─── _build_context_text ──────────────────────────────────────────────────────

class TestBuildContextText:

    def test_includes_project_name(self):
        ctx = ComponentContext()
        text = _build_context_text(ctx, "Acme Corp Project")
        assert "Acme Corp Project" in text

    def test_includes_email_count(self):
        ctx = ComponentContext(email_count=42)
        text = _build_context_text(ctx, "Test")
        assert "42" in text

    def test_includes_health_score_when_present(self):
        ctx = ComponentContext(health_score="red", health_score_numeric=30.5)
        text = _build_context_text(ctx, "Test")
        assert "red" in text
        assert "30.50" in text

    def test_none_health_score_numeric_does_not_crash(self):
        """Regression test for the TypeError fix when health_score_numeric is None."""
        ctx = ComponentContext(health_score="green", health_score_numeric=None)
        # Must NOT raise TypeError
        text = _build_context_text(ctx, "Test")
        assert "green" in text
        assert "N/A" in text

    def test_no_health_section_when_health_score_absent(self):
        ctx = ComponentContext(health_score=None, health_score_numeric=None)
        text = _build_context_text(ctx, "Test")
        assert "health" not in text.lower()

    def test_includes_positive_sentiment_label(self):
        ctx = ComponentContext(avg_sentiment=0.5)
        text = _build_context_text(ctx, "Test")
        assert "positive" in text

    def test_includes_negative_sentiment_label(self):
        ctx = ComponentContext(avg_sentiment=-0.5)
        text = _build_context_text(ctx, "Test")
        assert "negative" in text

    def test_neutral_sentiment_included(self):
        ctx = ComponentContext(avg_sentiment=0.05)
        text = _build_context_text(ctx, "Test")
        assert "neutral" in text

    def test_includes_signal_counts_when_present(self):
        ctx = ComponentContext(signal_counts={"escalation": 5, "appreciation": 2})
        text = _build_context_text(ctx, "Test")
        assert "escalation" in text

    def test_includes_escalation_snippets(self):
        ctx = ComponentContext(
            escalation_snippets=["Client is very angry.", "Deadline missed."]
        )
        text = _build_context_text(ctx, "Test")
        assert "Client is very angry." in text

    def test_escalation_snippets_capped_at_5(self):
        ctx = ComponentContext(
            escalation_snippets=[f"Snippet {i}" for i in range(10)]
        )
        text = _build_context_text(ctx, "Test")
        # Only first 5 should appear
        assert "Snippet 0" in text
        assert "Snippet 4" in text
        assert "Snippet 5" not in text

    def test_snippet_length_capped_at_150_chars(self):
        long_snippet = "A" * 300
        ctx = ComponentContext(escalation_snippets=[long_snippet])
        text = _build_context_text(ctx, "Test")
        # The snippet is sliced to 150 chars
        assert long_snippet not in text
        assert "A" * 150 in text

    def test_no_crash_with_all_none_fields(self):
        ctx = ComponentContext()
        text = _build_context_text(ctx, "")
        assert isinstance(text, str)

    def test_includes_health_factors_when_present(self):
        ctx = ComponentContext(
            health_score="amber",
            health_score_numeric=65.0,
            health_factors={"escalation": 0.4, "sentiment": -0.2},
        )
        text = _build_context_text(ctx, "Test")
        assert "escalation" in text

    def test_returns_multiline_string(self):
        ctx = ComponentContext(
            email_count=10,
            signal_counts={"escalation": 2},
            health_score="green",
            health_score_numeric=90.0,
            avg_sentiment=0.3,
        )
        text = _build_context_text(ctx, "Project X")
        lines = text.split("\n")
        assert len(lines) > 1
