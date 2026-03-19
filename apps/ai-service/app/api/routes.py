from typing import Optional, List
from fastapi import APIRouter, HTTPException, Body
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
import json
import logging

from app.models.request import (
    ChatRequest,
    EmbedRequest,
    IndexRequest,
    MigrateRequest,
    WisdomIndexRequest,
    WisdomSearchRequest,
    DeleteVectorsBody,
    VectorTestRequest,
)
from app.models.response import ChatResponse, IndexResponse, MigrateResponse, WisdomSearchResponse, WisdomSearchResult
from app.config import settings
from app.services.rag import rag_service
from app.services.vectorstore import vector_store, get_store_for_request
from app.services.code_converter import code_converter
from app.adapters import list_adapters

logger = logging.getLogger(__name__)

router = APIRouter()


@router.post("/chat", response_model=ChatResponse)
async def chat(request: ChatRequest):
    """Chat with the migration assistant"""
    try:
        result = await rag_service.chat(
            org_id=request.org_id,
            message=request.message,
            history=request.history,
            target_crm=request.target_crm,
            llm_provider=request.llm_provider,
            llm_api_key=request.llm_api_key,
            llm_model=request.llm_model,
            org_name=request.org_name,
            vector_config=request.vector_config,
        )
        return ChatResponse(**result)
    except Exception as e:
        logger.error(f"Chat error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/chat/stream")
async def chat_stream(request: ChatRequest):
    """Streaming chat with the migration assistant"""
    try:
        return StreamingResponse(
            rag_service.chat_stream(
                org_id=request.org_id,
                message=request.message,
                history=request.history,
                target_crm=request.target_crm,
                llm_provider=request.llm_provider,
                llm_api_key=request.llm_api_key,
                llm_model=request.llm_model,
                org_name=request.org_name,
                vector_config=request.vector_config,
            ),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )
    except Exception as e:
        logger.error(f"Chat stream error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/embed")
async def embed_texts(request: EmbedRequest):
    """Return embedding vectors for the given texts (OpenAI only, no Qdrant). Uses embedding_model/vector_size from request when set (Connect Vector)."""
    from app.services.vectorstore import _openai_embed_batch
    if not request.texts:
        return {"vectors": []}
    vectors = _openai_embed_batch(
        request.texts,
        model=request.embedding_model,
        vector_size=request.vector_size,
        api_key=getattr(request, "api_key", None),
    )
    return {"vectors": vectors}


@router.post("/index", response_model=IndexResponse)
async def index_metadata(request: IndexRequest):
    """Index Salesforce metadata into vector store"""
    try:
        store = get_store_for_request(request.vector_config)
        count = store.index_metadata(request.org_id, request.metadata, org_name=request.org_name)
        collections_after = store.list_collection_names()
        backend = (getattr(settings, "vector_store_backend", "qdrant") or "qdrant").strip().lower()
        qdrant_url = settings.qdrant_url if backend == "qdrant" else ""
        if request.vector_config:
            backend = request.vector_config.provider
            qdrant_url = getattr(request.vector_config, "url", None) or ""
        return IndexResponse(
            success=True,
            chunks_indexed=count,
            message=f"Indexed {count} items for org {request.org_id}",
            collections_after=collections_after,
            qdrant_url=qdrant_url or None,
        )
    except Exception as e:
        logger.error(f"Index error: {e}")
        return IndexResponse(success=False, message=str(e))


@router.post("/migrate", response_model=MigrateResponse)
async def migrate_code(request: MigrateRequest):
    """Convert Apex code to target CRM code"""
    try:
        result = await code_converter.convert(
            code=request.code,
            component_type=request.component_type,
            target_crm=request.target_crm,
            llm_provider=request.llm_provider,
            llm_api_key=request.llm_api_key,
            llm_model=request.llm_model,
            rulebook_system_prompt=request.rulebook_system_prompt,
            rulebook_rules=request.rulebook_rules,
            field_mapping_context=request.field_mapping_context,
        )
        return MigrateResponse(**result)
    except Exception as e:
        logger.error(f"Migrate error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/migrate/stream")
async def migrate_stream(request: MigrateRequest):
    """Streaming code conversion"""
    try:
        return StreamingResponse(
            code_converter.convert_stream(
                code=request.code,
                component_type=request.component_type,
                target_crm=request.target_crm,
                llm_provider=request.llm_provider,
                llm_api_key=request.llm_api_key,
                llm_model=request.llm_model,
                rulebook_system_prompt=request.rulebook_system_prompt,
                rulebook_rules=request.rulebook_rules,
                field_mapping_context=request.field_mapping_context,
            ),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )
    except Exception as e:
        logger.error(f"Migrate stream error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/qdrant-collections")
async def get_qdrant_collections():
    """List collection names (default store from env). For API verification."""
    backend = (getattr(settings, "vector_store_backend", "qdrant") or "qdrant").strip().lower()
    qdrant_url = settings.qdrant_url if backend == "qdrant" else ""
    try:
        names = vector_store.list_collection_names()
        return {"collections": names, "qdrant_url": qdrant_url}
    except Exception as e:
        logger.warning(f"qdrant-collections: {e}")
        return {"collections": [], "qdrant_url": qdrant_url, "error": str(e)}


@router.post("/vector/collections")
async def post_vector_collections(request: VectorTestRequest):
    """List collection/namespace names using optional vector_config. For testing Connect Vector credentials."""
    try:
        store = get_store_for_request(request.vector_config)
        names = store.list_collection_names()
        backend = getattr(request.vector_config, "provider", None) if request.vector_config else None
        if not backend:
            backend = (getattr(settings, "vector_store_backend", "qdrant") or "qdrant").strip().lower()
        return {"collections": names, "backend": backend or "unknown", "error": None}
    except Exception as e:
        logger.warning(f"vector/collections: {e}")
        return {"collections": [], "backend": None, "error": str(e)}


VALIDATE_SYSTEM_PROMPT = """You are a senior {target_language} code reviewer specializing in {target_crm} development.

Review the following converted {target_language} code for correctness.

Check for:
1. Missing using statements / imports / namespace references
2. Incorrect Dataverse/CRM API usage (wrong method names, wrong types)
3. Syntax errors or incomplete code blocks
4. Logic issues introduced during conversion (e.g. wrong trigger event, missing null checks)
5. Missing required interface implementations

Return ONLY valid JSON (no markdown fences) in this exact shape:
{{
  "verdict": "PASS" | "FAIL",
  "issues": ["issue 1", "issue 2"],
  "fixed_code": "<corrected full code if FAIL, empty string if PASS>"
}}"""


class ValidateRequest(BaseModel):
    code: str
    component_type: str = "apex_class"
    target_crm: str = "dynamics365"
    target_language: str = "C#"
    llm_provider: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_model: Optional[str] = None
    max_retries: int = 3


def _parse_validate_response(content: str) -> dict:
    """Parse LLM validate response, stripping markdown fences."""
    content = content.strip()
    if content.startswith("```"):
        parts = content.split("```")
        content = parts[1] if len(parts) > 1 else content
        if content.startswith("json"):
            content = content[4:].strip()
    try:
        return json.loads(content)
    except Exception:
        return {"verdict": "SKIP", "issues": [content[:500]], "fixed_code": ""}


@router.post("/convert/validate")
async def validate_code(req: ValidateRequest):
    """LLM-based code review with automatic fix loop (up to max_retries). Returns verdict, issues, fixed code."""
    from app.services.llm_client import get_llm_client, llm_chat_completion_with_usage

    client = get_llm_client(req.llm_provider, req.llm_api_key)
    if not client:
        from openai import AsyncOpenAI
        if settings.openai_api_key:
            client = AsyncOpenAI(api_key=settings.openai_api_key)

    if not client:
        return {
            "verdict": "SKIP",
            "issues": ["No LLM provider configured. Connect an LLM in Settings to use validation."],
            "fixed_code": "",
            "attempts": 0,
        }

    model = req.llm_model or settings.openai_chat_model
    max_retries = max(1, min(req.max_retries, 5))
    current_code = req.code
    last_result: dict = {"verdict": "FAIL", "issues": ["Validation did not complete"], "fixed_code": ""}
    last_usage = None

    system = VALIDATE_SYSTEM_PROMPT.format(
        target_language=req.target_language,
        target_crm=req.target_crm,
    )

    for attempt in range(1, max_retries + 1):
        try:
            result = await llm_chat_completion_with_usage(
                client=client,
                model=model,
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": f"Component type: {req.component_type}\nAttempt: {attempt}/{max_retries}\n\n```{req.target_language.lower()}\n{current_code}\n```"},
                ],
                temperature=0.1,
                max_tokens=4000,
            )
            last_usage = result.get("usage")
            data = _parse_validate_response(result["content"])
            last_result = data

            if data.get("verdict") == "PASS":
                return {**data, "usage": last_usage, "attempts": attempt}

            # If FAIL with a fix, apply fix and retry
            if data.get("fixed_code") and attempt < max_retries:
                current_code = data["fixed_code"]
                continue

        except Exception as e:
            logger.error(f"Validate attempt {attempt} error: {e}")
            last_result = {"verdict": "FAIL", "issues": [str(e)], "fixed_code": ""}

    return {**last_result, "usage": last_usage, "attempts": max_retries}


@router.delete("/delete/{org_id}")
async def delete_org_vectors(org_id: str, body: Optional[DeleteVectorsBody] = Body(None)):
    """Delete all vectors for an org (metadata + wisdom collections). Always returns 200 so indexing can continue; delete failures are non-fatal."""
    org_name = getattr(body, "org_name", None) if body else None
    vector_config = getattr(body, "vector_config", None) if body else None
    try:
        store = get_store_for_request(vector_config)
        store.delete_collection(org_id, org_name=org_name)
        return {"message": f"Deleted vectors for org {org_id}"}
    except Exception as e:
        logger.warning(f"Delete vectors (non-fatal): {e}")
        return {"message": f"No collections to delete for org {org_id}"}


@router.post("/wisdom/index")
async def wisdom_index(request: WisdomIndexRequest):
    """Index synced object schema for Wisdom AI (natural language → object/chart). Call after data sync."""
    try:
        store = get_store_for_request(request.vector_config)
        count = store.index_wisdom(request.org_id, request.objects, org_name=request.org_name)
        return {"success": True, "indexed": count, "message": f"Indexed {count} objects for Wisdom AI"}
    except Exception as e:
        # Log full details including Pinecone response body if available
        body = getattr(e, "body", None) or getattr(e, "response_body", None) or ""
        logger.error(f"Wisdom index error: {e} | response_body={body}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/wisdom/search", response_model=WisdomSearchResponse)
async def wisdom_search(request: WisdomSearchRequest):
    """Semantic search over Wisdom schema. Returns best-matching object(s) for the natural language query. Returns empty on vector DB failure (graceful degradation)."""
    try:
        store = get_store_for_request(request.vector_config)
        hits = store.search_wisdom(request.org_id, request.message, k=request.top_k, org_name=request.org_name)
        results = [
            WisdomSearchResult(
                objectApiName=h.get("objectApiName"),
                label=h.get("label"),
                groupByHint=h.get("groupByHint"),
                fieldNames=h.get("fieldNames") or [],
                score=h.get("score") or 0,
            )
            for h in hits
        ]
        top = results[0] if results else None
        return WisdomSearchResponse(
            results=results,
            objectApiName=top.objectApiName if top else None,
            groupByHint=top.groupByHint if top else None,
        )
    except Exception as e:
        logger.warning(f"Wisdom search error (returning empty): {e}")
        return WisdomSearchResponse(results=[], objectApiName=None, groupByHint=None)


@router.get("/adapters")
async def get_adapters():
    """List available CRM adapters"""
    return {"adapters": list_adapters()}
