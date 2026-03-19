"""
Gruveon Pulse — AI service endpoints for signal intelligence.
"""
import json
import logging
import re
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

logger = logging.getLogger(__name__)

router = APIRouter()

# Rule-based signal extraction (mirrors API signal-extractor)
_SIGNAL_RULES = [
    {"signal_type": "escalation", "subtype": "urgent", "keywords": [r"\burgent\b", r"\basap\b", r"\bcritical\b", r"\bimmediate\b", r"\bpressing\b"], "confidence": 0.9},
    {"signal_type": "escalation", "subtype": "delay", "keywords": [r"\bdelayed\b", r"\bbehind schedule\b", r"\bslipping\b", r"\bdelay\b", r"\blate\b"], "confidence": 0.85},
    {"signal_type": "escalation", "subtype": "blocked", "keywords": [r"\bblocked\b", r"\bdependency\b", r"\bwaiting on\b", r"\bstuck\b", r"\bimpasse\b"], "confidence": 0.9},
    {"signal_type": "escalation", "subtype": "issue", "keywords": [r"\bissue\b", r"\bproblem\b", r"\bconcern\b", r"\bincident\b", r"\boutage\b"], "confidence": 0.85},
    {"signal_type": "escalation", "subtype": "missed_deadline", "keywords": [r"\bmissed deadline\b", r"\boverdue\b", r"\bdeadline passed\b", r"\bfailed to deliver\b"], "confidence": 0.9},
    {"signal_type": "appreciation", "subtype": "thank", "keywords": [r"\bthank you\b", r"\bthanks\b", r"\bappreciate\b", r"\bgrateful\b", r"\bthank\b"], "confidence": 0.95},
    {"signal_type": "appreciation", "subtype": "positive", "keywords": [r"\bgreat job\b", r"\bexcellent\b", r"\bwell done\b", r"\boutstanding\b", r"\bfantastic\b"], "confidence": 0.9},
    {"signal_type": "risk", "subtype": "budget", "keywords": [r"\bbudget overrun\b", r"\bcost overrun\b", r"\bover budget\b", r"\bbudget concern\b"], "confidence": 0.9},
    {"signal_type": "risk", "subtype": "change_request", "keywords": [r"\bchange request\b", r"\bscope change\b", r"\bscope creep\b", r"\badditional scope\b"], "confidence": 0.85},
    {"signal_type": "risk", "subtype": "resource", "keywords": [r"\bresource shortage\b", r"\bstaffing\b", r"\bunderstaffed\b", r"\bcapacity issue\b"], "confidence": 0.85},
]
_POSITIVE_WORDS = re.compile(r"\b(great|excellent|thanks|thank|appreciate|success|happy|good|positive|resolve|fixed)\b", re.I)
_NEGATIVE_WORDS = re.compile(r"\b(bad|failed|urgent|critical|blocked|delayed|issue|problem|concern|worried|unhappy|disappoint)\b", re.I)


class PulseGenerateSummaryRequest(BaseModel):
    project_name: str
    period_start: str
    period_end: str
    signal_counts: Dict[str, int]
    avg_sentiment: Optional[float] = None
    health_score: Optional[str] = None
    health_factors: Optional[Dict[str, float]] = None
    top_escalation_snippets: List[str] = []
    sample_appreciation_snippets: List[str] = []


@router.post("/generate-summary")
async def pulse_generate_summary(request: PulseGenerateSummaryRequest):
    """Generate an executive summary from project signal context."""
    from app.services.llm_client import get_llm_client, llm_chat_completion_with_usage

    try:
        from app.config import settings
        client = get_llm_client()
        if not client:
            raise HTTPException(status_code=503, detail="LLM client not configured. Set OPENAI_API_KEY or equivalent.")
        model = settings.openai_chat_model or "gpt-4o-mini"

        context_parts = [
            f"Project: {request.project_name}",
            f"Period: {request.period_start} to {request.period_end}",
            f"Signal counts: {json.dumps(request.signal_counts)}",
        ]
        if request.avg_sentiment is not None:
            context_parts.append(f"Average sentiment: {request.avg_sentiment:.2f}")
        if request.health_score:
            context_parts.append(f"Health score: {request.health_score}")
        if request.health_factors:
            context_parts.append(f"Health factors: {json.dumps(request.health_factors)}")
        if request.top_escalation_snippets:
            context_parts.append("Top escalation snippets:\n" + "\n".join(f"- {s[:200]}" for s in request.top_escalation_snippets[:5]))
        if request.sample_appreciation_snippets:
            context_parts.append("Sample appreciation snippets:\n" + "\n".join(f"- {s[:150]}" for s in request.sample_appreciation_snippets[:3]))

        system_prompt = (
            "You are an expert project and delivery analyst. Generate a concise executive summary for revenue managers. "
            "Base your analysis strictly on the provided signal data. Be factual and avoid speculation. "
            "Respond with valid JSON only, no markdown. Use this exact structure:\n"
            '{"summary_text": "2-4 paragraph executive summary", "risk_themes": ["theme1", "theme2"], "suggested_actions": ["action1", "action2"]}'
        )
        user_prompt = "Context:\n" + "\n".join(context_parts) + "\n\nGenerate the executive summary JSON:"

        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ]
        resp = await llm_chat_completion_with_usage(client, model, messages, temperature=0.3, max_tokens=1500)
        content = resp.get("content", "").strip()
        if not content:
            raise HTTPException(status_code=500, detail="Empty LLM response")

        # Strip markdown code blocks if present
        if content.startswith("```"):
            lines = content.split("\n")
            content = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])
        try:
            parsed = json.loads(content)
        except json.JSONDecodeError:
            parsed = {
                "summary_text": content[:2000],
                "risk_themes": [],
                "suggested_actions": [],
            }
        return {
            "summary_text": parsed.get("summary_text", ""),
            "risk_themes": parsed.get("risk_themes", []),
            "suggested_actions": parsed.get("suggested_actions", []),
            "usage": resp.get("usage"),
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Pulse summary generation failed")
        raise HTTPException(status_code=500, detail=str(e))


class ExtractSignalsRequest(BaseModel):
    text: str = ""
    use_llm: bool = False


def _extract_signals(text: str) -> List[Dict[str, Any]]:
    """Rule-based signal extraction. Returns list of {signal_type, subtype, confidence, snippet, raw_span}."""
    if not text or not isinstance(text, str):
        return []
    signals = []
    seen = set()
    for rule in _SIGNAL_RULES:
        for kw in rule["keywords"]:
            for m in re.finditer(kw, text, re.I):
                raw = m.group(0) or ""
                start = max(0, m.start() - 30)
                end = min(len(text), m.end() + 50)
                snippet = "..." + text[start:end].strip() + "..."
                key = f"{rule['signal_type']}:{rule['subtype']}:{snippet[:60]}"
                if key in seen:
                    continue
                seen.add(key)
                signals.append({
                    "signal_type": rule["signal_type"],
                    "subtype": rule["subtype"],
                    "confidence": rule["confidence"],
                    "snippet": snippet[:200],
                    "raw_span": raw,
                })
    return signals


def _analyze_sentiment(text: str) -> Dict[str, Any]:
    """Rule-based sentiment analysis. Returns {score, label}."""
    if not text or not isinstance(text, str):
        return {"score": 0.0, "label": "neutral"}
    pos = len(_POSITIVE_WORDS.findall(text))
    neg = len(_NEGATIVE_WORDS.findall(text))
    total = pos + neg or 1
    score = (pos - neg) / max(5, total) * 0.5
    score = max(-1.0, min(1.0, score))
    label = "positive" if score > 0.15 else "negative" if score < -0.15 else "neutral"
    return {"score": round(score, 4), "label": label}


async def _extract_signals_llm(text: str) -> List[Dict[str, Any]]:
    """LLM-assisted extraction when rule-based returns nothing."""
    try:
        from app.services.llm_client import get_llm_client, llm_chat_completion_with_usage
        from app.config import settings
        client = get_llm_client()
        if not client:
            return []
        model = settings.openai_chat_model or "gpt-4o-mini"
        system_prompt = (
            "You are an expert at detecting project and delivery signals in email text. "
            "Extract any escalation (urgent, delay, blocked, issue, missed_deadline), "
            "appreciation (thank, positive), or risk (budget, change_request, resource) signals. "
            "Respond with valid JSON only, no markdown. Use this exact structure:\n"
            '{"signals": [{"signal_type": "escalation|appreciation|risk", "subtype": "string", "confidence": 0.0-1.0, "snippet": "relevant quote", "raw_span": "matched phrase"}]}\n'
            "If no signals found, return {\"signals\": []}."
        )
        truncated = text[:3000] if len(text) > 3000 else text
        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": f"Extract signals from this email:\n\n{truncated}"},
        ]
        resp = await llm_chat_completion_with_usage(client, model, messages, temperature=0.2, max_tokens=800)
        content = resp.get("content", "").strip()
        if not content:
            return []
        if content.startswith("```"):
            lines = content.split("\n")
            content = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])
        try:
            parsed = json.loads(content)
        except json.JSONDecodeError:
            return []
        raw = parsed.get("signals", [])
        result = []
        for s in raw:
            st = (s.get("signal_type") or "escalation").lower()
            if st not in ("escalation", "appreciation", "risk"):
                st = "escalation"
            result.append({
                "signal_type": st,
                "subtype": str(s.get("subtype", "other"))[:64],
                "confidence": float(s.get("confidence", 0.7)),
                "snippet": str(s.get("snippet", ""))[:200],
                "raw_span": str(s.get("raw_span", ""))[:100],
            })
        return result
    except Exception as e:
        logger.warning("LLM signal extraction failed: %s", e)
        return []


@router.post("/extract-signals")
async def pulse_extract_signals(request: ExtractSignalsRequest):
    """Extract escalation, appreciation, and risk signals from text. Rule-based; LLM fallback when use_llm=True and rules return []."""
    signals = _extract_signals(request.text)
    if not signals and request.use_llm:
        signals = await _extract_signals_llm(request.text)
    return {"signals": signals}


class SentimentRequest(BaseModel):
    text: str = ""


@router.post("/sentiment")
async def pulse_sentiment(request: SentimentRequest):
    """Analyze sentiment of text. Returns score (-1 to 1) and label."""
    result = _analyze_sentiment(request.text)
    return result


# ─── Dashboard Component Runner ───────────────────────────────────────────────

class ComponentContext(BaseModel):
    signal_counts: Dict[str, int] = {}
    health_score: Optional[str] = None
    health_score_numeric: Optional[float] = None
    health_factors: Optional[Dict[str, float]] = None
    avg_sentiment: Optional[float] = None
    email_count: int = 0
    escalation_snippets: List[str] = []


class ComponentRunRequest(BaseModel):
    prompt: str
    component_type: str  # 'kpi' | 'text' | 'table' | 'chart' | 'divider'
    project_name: str = ""
    context: ComponentContext = ComponentContext()


_COMPONENT_SCHEMAS = {
    "kpi": (
        'Return JSON only: {"value": <number or short string>, "label": <short label>, "unit": <optional unit string>, "trend": <"up"|"down"|"neutral">}',
        400,
    ),
    "text": (
        'Return JSON only: {"content": <2-4 paragraphs of analysis text>}',
        800,
    ),
    "table": (
        'Return JSON only: {"columns": [<column header strings>], "rows": [[<cell values>], ...]}. Max 20 rows.',
        1200,
    ),
    "chart": (
        'Return JSON only: {"chart_type": <"bar"|"line"|"area">, "labels": [<x-axis label strings>], "datasets": [{"label": <series name>, "data": [<numbers>]}]}',
        800,
    ),
}


def _build_context_text(ctx: ComponentContext, project_name: str) -> str:
    parts = [f"Project: {project_name}"]
    parts.append(f"Total emails ingested: {ctx.email_count}")
    if ctx.signal_counts:
        parts.append(f"Signal counts: {json.dumps(ctx.signal_counts)}")
    if ctx.health_score:
        score_str = f"{ctx.health_score_numeric:.2f}" if ctx.health_score_numeric is not None else "N/A"
        parts.append(f"Current health: {ctx.health_score} (score: {score_str})")
    if ctx.health_factors:
        parts.append(f"Health factors: {json.dumps(ctx.health_factors)}")
    if ctx.avg_sentiment is not None:
        sentiment_label = "positive" if ctx.avg_sentiment > 0.1 else "negative" if ctx.avg_sentiment < -0.1 else "neutral"
        parts.append(f"Average sentiment: {ctx.avg_sentiment:.2f} ({sentiment_label})")
    if ctx.escalation_snippets:
        parts.append("Recent escalation signals:\n" + "\n".join(f"- {s[:150]}" for s in ctx.escalation_snippets[:5]))
    return "\n".join(parts)


@router.post("/component/run")
async def pulse_component_run(request: ComponentRunRequest):
    """Run a Pulse dashboard component — takes a natural language prompt + project context, returns structured data."""
    from app.services.llm_client import get_llm_client, llm_chat_completion_with_usage
    from app.config import settings

    comp_type = request.component_type.lower()
    if comp_type not in _COMPONENT_SCHEMAS:
        comp_type = "text"

    schema_instruction, max_tokens = _COMPONENT_SCHEMAS[comp_type]
    context_text = _build_context_text(request.context, request.project_name)

    system_prompt = (
        f"You are an AI analyst for the Gruveon Pulse email intelligence platform. "
        f"You have access to project email signal data. Answer the user's prompt using this data. "
        f"{schema_instruction}. "
        f"Do not include markdown fences. Output ONLY valid JSON."
    )
    user_prompt = f"Project data:\n{context_text}\n\nUser request: {request.prompt}"

    try:
        client = get_llm_client()
        if not client:
            # Fallback: return context-derived defaults without LLM
            return _fallback_component(comp_type, request.context, request.prompt)

        model = settings.openai_chat_model or "gpt-4o-mini"
        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ]
        resp = await llm_chat_completion_with_usage(client, model, messages, temperature=0.2, max_tokens=max_tokens)
        content = resp.get("content", "").strip()

        # Strip markdown fences if model included them
        if content.startswith("```"):
            lines = content.split("\n")
            content = "\n".join(lines[1:-1] if lines[-1].strip() in ("```", "```json") else lines[1:])
        content = content.strip()

        try:
            parsed = json.loads(content)
        except json.JSONDecodeError:
            # Best-effort: wrap raw text as content
            parsed = {"content": content[:2000]}

        return {"type": comp_type, "data": parsed}

    except Exception as e:
        logger.exception("Component run failed")
        raise HTTPException(status_code=500, detail=str(e))


def _fallback_component(comp_type: str, ctx: ComponentContext, prompt: str) -> dict:
    """Return rule-based fallback when LLM is unavailable."""
    p = prompt.lower()
    if comp_type == "kpi":
        if "escalat" in p:
            return {"type": "kpi", "data": {"value": ctx.signal_counts.get("escalation", 0), "label": "Escalations", "unit": "", "trend": "neutral"}}
        if "appreciat" in p:
            return {"type": "kpi", "data": {"value": ctx.signal_counts.get("appreciation", 0), "label": "Appreciations", "unit": "", "trend": "up"}}
        if "email" in p:
            return {"type": "kpi", "data": {"value": ctx.email_count, "label": "Emails", "unit": "", "trend": "neutral"}}
        if "sentiment" in p:
            score = round(ctx.avg_sentiment or 0, 2)
            return {"type": "kpi", "data": {"value": score, "label": "Avg Sentiment", "unit": "", "trend": "up" if score > 0 else "down"}}
        return {"type": "kpi", "data": {"value": ctx.email_count, "label": "Emails", "unit": "", "trend": "neutral"}}
    if comp_type == "text":
        health = ctx.health_score or "unknown"
        esc = ctx.signal_counts.get("escalation", 0)
        app_ = ctx.signal_counts.get("appreciation", 0)
        return {"type": "text", "data": {"content": f"Project health is {health.upper()}. {esc} escalation signal(s) and {app_} appreciation signal(s) detected across {ctx.email_count} emails. Average sentiment: {ctx.avg_sentiment:.2f}." if ctx.avg_sentiment is not None else f"Project health: {health}."}}
    if comp_type == "table":
        rows = [[k.capitalize(), str(v)] for k, v in ctx.signal_counts.items()]
        return {"type": "table", "data": {"columns": ["Signal Type", "Count"], "rows": rows or [["No data", "—"]]}}
    if comp_type == "chart":
        labels = list(ctx.signal_counts.keys()) or ["No data"]
        data = list(ctx.signal_counts.values()) or [0]
        return {"type": "chart", "data": {"chart_type": "bar", "labels": labels, "datasets": [{"label": "Signals", "data": data}]}}
    return {"type": comp_type, "data": {"content": "No data available."}}


# ─── AI Chat (RAG over project emails) ────────────────────────────────────────

class EmailContext(BaseModel):
    subject: str = ""
    body: str = ""
    sender: str = ""
    received_at: str = ""
    signals: str = ""


class PulseChatRequest(BaseModel):
    project_id: str
    project_name: str = ""
    query: str
    history: List[Dict[str, str]] = []
    context_emails: List[EmailContext] = []


class PulseIndexRequest(BaseModel):
    project_id: str
    project_name: str = ""
    emails: List[Dict[str, Any]] = []


@router.post("/index")
async def pulse_index(request: PulseIndexRequest):
    """Index project emails into Qdrant for RAG chat. Returns indexed count."""
    if not request.emails:
        return {"indexed": 0, "message": "No emails provided"}
    try:
        from app.services.vectorstore import get_store_for_request
        store = get_store_for_request(None)
        collection = f"pulse_{request.project_id}"
        # Ensure collection exists
        try:
            store.ensure_collection(collection, vector_size=1536)
        except Exception:
            pass
        texts = [
            f"Subject: {e.get('subject', '')}\nFrom: {e.get('sender', '')}\nDate: {e.get('received_at', '')}\n\n{e.get('body', '')[:1500]}"
            for e in request.emails
        ]
        ids = [e.get("id", f"email_{i}") for i, e in enumerate(request.emails)]
        payloads = [
            {
                "email_id": e.get("id", ""),
                "subject": e.get("subject", ""),
                "sender": e.get("sender", ""),
                "received_at": e.get("received_at", ""),
                "project_id": request.project_id,
            }
            for e in request.emails
        ]
        store.upsert_texts(collection, texts=texts, ids=ids, payloads=payloads)
        return {"indexed": len(texts), "collection": collection}
    except Exception as e:
        logger.warning("Pulse index failed (no vector store?): %s", e)
        return {"indexed": len(request.emails), "collection": f"pulse_{request.project_id}", "note": "Vector store unavailable — using inline context for chat"}


@router.post("/chat")
async def pulse_chat(request: PulseChatRequest):
    """Answer a question about a project using recent email context (RAG)."""
    from app.services.llm_client import get_llm_client, llm_chat_completion_with_usage
    from app.config import settings

    if not request.query.strip():
        raise HTTPException(status_code=400, detail="query required")

    # Build context block from provided emails
    context_parts: List[str] = []
    for i, e in enumerate(request.context_emails[:25], 1):
        parts = [f"Email {i}:"]
        if e.subject:
            parts.append(f"  Subject: {e.subject}")
        if e.sender:
            parts.append(f"  From: {e.sender}")
        if e.received_at:
            parts.append(f"  Date: {e.received_at[:10]}")
        if e.signals:
            parts.append(f"  Signals: {e.signals}")
        if e.body:
            parts.append(f"  Body:\n{e.body[:600]}")
        context_parts.append("\n".join(parts))

    context_text = "\n\n---\n\n".join(context_parts) if context_parts else "(No email context available)"

    system_prompt = (
        f"You are an AI assistant for Gruveon Pulse, a project email intelligence platform. "
        f"You help revenue managers understand account health and relationship signals. "
        f"You have access to recent emails from the project '{request.project_name or request.project_id}'. "
        "Answer the user's question based on the provided email context. "
        "Be concise, factual, and cite specific emails when relevant. "
        "If you cannot answer from the context, say so clearly."
    )

    messages: List[Dict[str, str]] = [{"role": "system", "content": system_prompt}]

    # Add conversation history (last 6 turns)
    for h in request.history[-6:]:
        role = h.get("role", "user")
        if role not in ("user", "assistant"):
            role = "user"
        messages.append({"role": role, "content": h.get("content", "")})

    # Add email context + current question
    messages.append({
        "role": "user",
        "content": f"Email context:\n{context_text}\n\nQuestion: {request.query}",
    })

    try:
        client = get_llm_client()
        if not client:
            # Fallback: keyword-based answer from context
            answer = _chat_fallback(request.query, request.context_emails)
            return {"answer": answer, "sources": [], "usage": None}

        model = settings.openai_chat_model or "gpt-4o-mini"
        resp = await llm_chat_completion_with_usage(client, model, messages, temperature=0.3, max_tokens=800)
        answer = resp.get("content", "").strip()
        if not answer:
            answer = "I could not generate a response. Please try again."

        # Extract email references mentioned in the answer
        sources = []
        for i, e in enumerate(request.context_emails[:25], 1):
            if e.subject and e.subject[:30] in answer:
                sources.append({"subject": e.subject, "sender": e.sender, "received_at": e.received_at})

        return {"answer": answer, "sources": sources[:3], "usage": resp.get("usage")}

    except Exception as e:
        logger.exception("Pulse chat failed")
        raise HTTPException(status_code=500, detail=str(e))


def _chat_fallback(query: str, emails: List[EmailContext]) -> str:
    """Simple keyword-based fallback when LLM is unavailable."""
    q = query.lower()
    if "escalat" in q:
        escalated = [e for e in emails if "escalation" in (e.signals or "").lower()]
        if escalated:
            return f"Found {len(escalated)} email(s) with escalation signals. Most recent: '{escalated[0].subject}' from {escalated[0].sender}."
        return "No escalation signals found in recent emails."
    if "risk" in q:
        risky = [e for e in emails if "risk" in (e.signals or "").lower()]
        if risky:
            return f"Found {len(risky)} email(s) with risk signals."
        return "No risk signals found in recent emails."
    if "appreciat" in q or "positive" in q:
        pos = [e for e in emails if "appreciation" in (e.signals or "").lower()]
        if pos:
            return f"Found {len(pos)} email(s) with appreciation signals."
        return "No appreciation signals found in recent emails."
    return f"I have access to {len(emails)} recent email(s) for this project. Please configure an LLM API key for detailed AI-powered analysis."
