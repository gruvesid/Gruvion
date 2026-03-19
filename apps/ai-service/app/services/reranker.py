"""
Re-ranking service using Cohere rerank-english-v3.0.
Phase 1.5 of Orbit Implementation Roadmap.
Skips reranking if COHERE_API_KEY is not set (graceful degradation).
"""
import logging
from typing import List, Dict, Any, Optional

logger = logging.getLogger(__name__)

RERANK_MODEL = "rerank-english-v3.0"


def _get_reranker_client():
    """Lazy-load Cohere client; returns None if unavailable."""
    from app.config import settings
    api_key = getattr(settings, "cohere_api_key", None) or ""
    if not str(api_key).strip():
        return None
    try:
        import cohere
        # Prefer ClientV2 (Cohere v2 API); fallback to Client for older SDK
        if hasattr(cohere, "ClientV2"):
            return cohere.ClientV2(api_key=api_key)
        return cohere.Client(api_key=api_key)
    except ImportError:
        logger.debug("cohere package not installed; skipping rerank")
        return None
    except Exception as e:
        logger.warning(f"Cohere client init failed: {e}")
        return None


def rerank(
    query: str,
    documents: List[Dict[str, Any]],
    top_n: int = 10,
    text_key: str = "content",
) -> List[Dict[str, Any]]:
    """
    Rerank documents by relevance to the query using Cohere rerank-english-v3.0.
    Returns documents in reranked order with updated scores.
    If Cohere is unavailable, returns documents unchanged.
    """
    if not documents:
        return documents

    client = _get_reranker_client()
    if not client:
        return documents

    try:
        doc_texts = [d.get(text_key, "") or "" for d in documents]
        response = client.rerank(
            model=RERANK_MODEL,
            query=query,
            documents=doc_texts,
            top_n=min(top_n, len(documents)),
        )
    except Exception as e:
        logger.warning(f"Cohere rerank failed: {e}")
        return documents

    # response.results is list of RerankResult with index, relevance_score
    results = getattr(response, "results", None) or []
    if not results:
        return documents

    idx_to_doc = {i: dict(d) for i, d in enumerate(documents)}
    reranked = []
    for r in results:
        idx = getattr(r, "index", -1)
        score = getattr(r, "relevance_score", None)
        if idx >= 0 and idx in idx_to_doc:
            doc = idx_to_doc[idx]
            if score is not None:
                doc["score"] = round(score, 4)
            reranked.append(doc)

    return reranked
