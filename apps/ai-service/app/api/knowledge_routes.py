"""
Phase 2.3 & 3.3 — Knowledge services endpoints.
- POST /v1/knowledge/search: search across shared + caller-app collections with ACL.
- POST /v1/knowledge/generate: AI article generation
- POST /v1/knowledge/gaps: Knowledge gap analysis
- POST /v1/knowledge/gaps/record: Record a search query for gap analysis
"""
import logging
from typing import Optional, List
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.models.request import KnowledgeSearchRequest
from app.services.knowledge import get_readable_collections, get_collection
from app.services.vectorstore import knowledge_search_multi

logger = logging.getLogger(__name__)

router = APIRouter()


# ---------- Models ----------

class ArticleGenerateRequest(BaseModel):
    topic: str
    collection_name: Optional[str] = None
    llm_provider: str
    llm_api_key: str
    llm_model: str
    additional_instructions: Optional[str] = ""
    use_knowledge_base: bool = True
    max_context_chunks: int = 8


class ArticleExpandRequest(BaseModel):
    content: str
    expansion_topic: str
    llm_provider: str
    llm_api_key: str
    llm_model: str


class ArticleImproveRequest(BaseModel):
    content: str
    improvement_type: str = "clarity"  # clarity, depth, examples, structure
    llm_provider: str
    llm_api_key: str
    llm_model: str


class GapAnalysisRequest(BaseModel):
    llm_provider: str
    llm_api_key: str
    llm_model: str
    days: int = 30
    collection: Optional[str] = None
    min_query_count: int = 2


class RecordQueryRequest(BaseModel):
    query: str
    result_count: int
    user_id: Optional[str] = None
    collection: Optional[str] = None
    satisfaction_score: Optional[float] = None


class ClusterQueriesRequest(BaseModel):
    llm_provider: str
    llm_api_key: str
    llm_model: str
    days: int = 30
    collection: Optional[str] = None


# ---------- Article Generation Endpoints ----------

@router.post("/knowledge/generate")
async def generate_article(request: ArticleGenerateRequest):
    """Generate a knowledge base article from a topic."""
    try:
        from app.services.knowledge_gen import knowledge_generator
        
        article = await knowledge_generator.generate_article(
            topic=request.topic,
            collection_name=request.collection_name,
            llm_provider=request.llm_provider,
            llm_api_key=request.llm_api_key,
            llm_model=request.llm_model,
            additional_instructions=request.additional_instructions or "",
            use_knowledge_base=request.use_knowledge_base,
            max_context_chunks=request.max_context_chunks,
        )
        
        return {
            "title": article.title,
            "content": article.content,
            "summary": article.summary,
            "sections": article.sections,
            "sources_used": article.sources_used,
            "suggested_tags": article.suggested_tags,
            "word_count": article.word_count,
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.exception("Article generation failed")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/knowledge/expand")
async def expand_article(request: ArticleExpandRequest):
    """Expand an existing article with a new section."""
    try:
        from app.services.knowledge_gen import knowledge_generator
        
        new_section = await knowledge_generator.expand_article(
            existing_content=request.content,
            expansion_topic=request.expansion_topic,
            llm_provider=request.llm_provider,
            llm_api_key=request.llm_api_key,
            llm_model=request.llm_model,
        )
        
        return {"new_section": new_section}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.exception("Article expansion failed")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/knowledge/improve")
async def improve_article(request: ArticleImproveRequest):
    """Improve an existing article."""
    try:
        from app.services.knowledge_gen import knowledge_generator
        
        improved_content, changes = await knowledge_generator.improve_article(
            content=request.content,
            improvement_type=request.improvement_type,
            llm_provider=request.llm_provider,
            llm_api_key=request.llm_api_key,
            llm_model=request.llm_model,
        )
        
        return {
            "content": improved_content,
            "changes": changes,
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.exception("Article improvement failed")
        raise HTTPException(status_code=500, detail=str(e))


# ---------- Knowledge Gap Endpoints ----------

@router.post("/knowledge/gaps")
async def analyze_gaps(request: GapAnalysisRequest):
    """Analyze search queries to identify knowledge gaps."""
    try:
        from app.services.knowledge_gaps import knowledge_gap_detector
        
        report = await knowledge_gap_detector.analyze_gaps(
            llm_provider=request.llm_provider,
            llm_api_key=request.llm_api_key,
            llm_model=request.llm_model,
            days=request.days,
            collection=request.collection,
            min_query_count=request.min_query_count,
        )
        
        return {
            "analysis_period": report.analysis_period,
            "total_queries_analyzed": report.total_queries_analyzed,
            "gaps": [
                {
                    "topic": g.topic,
                    "description": g.description,
                    "query_count": g.query_count,
                    "sample_queries": g.sample_queries,
                    "priority": g.priority,
                    "suggested_articles": g.suggested_articles,
                }
                for g in report.gaps
            ],
            "top_performing_topics": report.top_performing_topics,
            "recommendations": report.recommendations,
            "generated_at": report.generated_at,
        }
    except Exception as e:
        logger.exception("Gap analysis failed")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/knowledge/gaps/record")
async def record_query(request: RecordQueryRequest):
    """Record a search query for gap analysis."""
    try:
        from app.services.knowledge_gaps import knowledge_gap_detector
        
        knowledge_gap_detector.record_query(
            query=request.query,
            result_count=request.result_count,
            user_id=request.user_id,
            collection=request.collection,
            satisfaction_score=request.satisfaction_score,
        )
        
        return {"recorded": True}
    except Exception as e:
        logger.exception("Failed to record query")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/knowledge/gaps/stats")
async def get_gap_stats(days: int = 30, collection: Optional[str] = None):
    """Get query statistics for gap analysis."""
    try:
        from app.services.knowledge_gaps import knowledge_gap_detector
        
        return knowledge_gap_detector.get_stats(days=days, collection=collection)
    except Exception as e:
        logger.exception("Failed to get gap stats")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/knowledge/cluster")
async def cluster_queries(request: ClusterQueriesRequest):
    """Cluster recent queries into topic groups."""
    try:
        from app.services.knowledge_gaps import knowledge_gap_detector
        
        clusters = await knowledge_gap_detector.cluster_queries(
            llm_provider=request.llm_provider,
            llm_api_key=request.llm_api_key,
            llm_model=request.llm_model,
            days=request.days,
            collection=request.collection,
        )
        
        return {"clusters": clusters}
    except Exception as e:
        logger.exception("Query clustering failed")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/knowledge/search")
async def knowledge_search(request: KnowledgeSearchRequest):
    """
    Search knowledge across collections the caller_app is allowed to read.
    If namespaces is empty, uses shared + caller_app. Otherwise uses only the requested namespaces (must be allowed).
    """
    if not request.query or not request.query.strip():
        raise HTTPException(status_code=400, detail="query is required")
    if not request.org_id or not str(request.org_id).strip():
        raise HTTPException(status_code=400, detail="org_id is required")

    org_id = str(request.org_id).strip()
    caller = (request.caller_app or "orbit").strip().lower()

    allowed = get_readable_collections(org_id, caller)
    if request.namespaces:
        requested = [get_collection(org_id, ns.strip()) for ns in request.namespaces if ns and ns.strip()]
        collection_names = [c for c in requested if c in allowed]
    else:
        collection_names = allowed

    if not collection_names:
        return {"results": [], "collections_queried": []}

    try:
        results = knowledge_search_multi(
            collection_names=collection_names,
            query=request.query.strip(),
            limit=min(request.limit, 50),
            filter_payload=request.filter_payload or None,
        )
        for r in results:
            r.pop("_collection", None)
        return {
            "results": results,
            "collections_queried": collection_names,
        }
    except Exception as e:
        logger.exception("knowledge/search error")
        raise HTTPException(status_code=500, detail=str(e))
