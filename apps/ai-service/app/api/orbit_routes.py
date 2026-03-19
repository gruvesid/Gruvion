"""
Orbit Enterprise AI Platform — AI service endpoints.
Provides /orbit/index, /orbit/search, and /orbit/parse-and-index using the existing vectorstore.
"""
import base64
import os
import re
import uuid
from typing import List, Optional, Dict, Any
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
import logging

logger = logging.getLogger(__name__)

router = APIRouter()

# ---------- Models ----------

class OrbitDocument(BaseModel):
    id: str
    text: str
    source_name: str
    source_id: str
    source_type: Optional[str] = "text"


class OrbitIndexRequest(BaseModel):
    collection_name: str
    documents: List[OrbitDocument]
    llm_api_key: Optional[str] = None  # user's OpenAI key from LLM connector


class OrbitSearchRequest(BaseModel):
    collection_name: str
    query: str
    limit: int = 10
    user_id: Optional[str] = None
    filter_payload: Optional[dict] = None  # e.g. {"source_ids": ["id1","id2"]} for ACL
    llm_api_key: Optional[str] = None  # user's OpenAI key from LLM connector


class OrbitParseAndIndexRequest(BaseModel):
    collection_name: str
    filename: str
    content_base64: str
    source_name: str
    source_id: str
    llm_api_key: Optional[str] = None  # user's OpenAI key from LLM connector


# ---------- Helpers ----------

from app.services.chunking import chunk_for_indexing
from app.services.parsers import parse_document


# ---------- Collection Management (Phase 1.6) ----------

class OrbitCollectionDeleteRequest(BaseModel):
    collection_name: str


@router.get("/collections")
async def orbit_list_collections():
    """List Orbit-related Qdrant collection names (orbit_* and org_*_orbit)."""
    try:
        from app.services.vectorstore import vector_store
        names = vector_store.list_collection_names()
        orbit_names = [
            n for n in names
            if n.startswith("orbit_") or (n.startswith("org_") and n.endswith("_orbit"))
        ]
        return {"collections": orbit_names}
    except Exception as e:
        logger.error(f"Orbit list collections error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


class OrbitExportRequest(BaseModel):
    collection_name: str
    limit: int = 10000
    filter_payload: Optional[dict] = None  # e.g. {"source_ids": ["id1","id2"]}


@router.post("/export")
async def orbit_export(request: OrbitExportRequest):
    """Export chunks from an Orbit collection as JSON (for fine-tuning, backup, indexed data explorer)."""
    try:
        from app.services.vectorstore import vector_store, orbit_export_chunks

        name = (request.collection_name or "").strip()
        if not (name.startswith("orbit_") or (name.startswith("org_") and name.endswith("_orbit"))):
            raise HTTPException(status_code=400, detail="Only orbit_* or org_*_orbit collections can be exported")
        limit = min(50000, max(1, request.limit))
        chunks = orbit_export_chunks(
            collection_name=name,
            limit=limit,
            client=vector_store._get_client(),
            filter_payload=request.filter_payload,
        )
        return {"chunks": chunks, "count": len(chunks)}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Orbit export error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


class OrbitScrollRequest(BaseModel):
    collection_name: str
    limit: int = 100
    offset: Optional[str] = None
    filter_payload: Optional[dict] = None
    with_payload: bool = True
    with_vector: bool = False


@router.post("/collections/scroll")
async def orbit_scroll_collection(request: OrbitScrollRequest):
    """Paginated browse of an Orbit collection. Returns points with optional payload and vectors."""
    name = (request.collection_name or "").strip()
    if not (name.startswith("orbit_") or (name.startswith("org_") and name.endswith("_orbit"))):
        raise HTTPException(status_code=400, detail="Only orbit_* or org_*_orbit collections can be scrolled")
    try:
        from app.services.vectorstore import vector_store
        from qdrant_client import models as qdrant_models

        client = vector_store._get_client()
        if client is None:
            raise HTTPException(status_code=500, detail="Vector store not configured")

        limit = min(1000, max(1, request.limit))
        
        query_filter = None
        if request.filter_payload:
            must_conditions = []
            for key, value in request.filter_payload.items():
                if isinstance(value, list):
                    must_conditions.append(
                        qdrant_models.FieldCondition(
                            key=key,
                            match=qdrant_models.MatchAny(any=value)
                        )
                    )
                else:
                    must_conditions.append(
                        qdrant_models.FieldCondition(
                            key=key,
                            match=qdrant_models.MatchValue(value=value)
                        )
                    )
            if must_conditions:
                query_filter = qdrant_models.Filter(must=must_conditions)

        points_batch, next_offset = client.scroll(
            collection_name=name,
            limit=limit,
            offset=request.offset,
            scroll_filter=query_filter,
            with_payload=request.with_payload,
            with_vectors=request.with_vector,
        )

        results = []
        for point in points_batch:
            item = {
                "id": str(point.id),
                "payload": point.payload if request.with_payload else None,
            }
            if request.with_vector and point.vector:
                item["vector"] = point.vector
            results.append(item)

        return {
            "points": results,
            "count": len(results),
            "next_offset": str(next_offset) if next_offset else None,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Orbit scroll error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/collections/delete")
async def orbit_delete_collection(request: OrbitCollectionDeleteRequest):
    """Delete an Orbit collection by name. Only orbit_* collections allowed."""
    name = (request.collection_name or "").strip()
    if not (name.startswith("orbit_") or (name.startswith("org_") and name.endswith("_orbit"))):
        raise HTTPException(status_code=400, detail="Only orbit_* or org_*_orbit collections can be deleted")
    try:
        from app.services.vectorstore import vector_store
        vector_store.delete_collection_by_name(name)
        return {"success": True, "deleted": name}
    except Exception as e:
        logger.error(f"Orbit delete collection error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


class OrbitDeleteBySourceRequest(BaseModel):
    collection_name: str
    source_id: str


@router.post("/delete-by-source")
async def orbit_delete_by_source(request: OrbitDeleteBySourceRequest):
    """Delete all vector chunks for a given data source (source_id) within an Orbit collection."""
    name = (request.collection_name or "").strip()
    source_id = (request.source_id or "").strip()
    if not name or not source_id:
        raise HTTPException(status_code=400, detail="collection_name and source_id are required")
    if not (name.startswith("orbit_") or (name.startswith("org_") and name.endswith("_orbit"))):
        raise HTTPException(status_code=400, detail="Only orbit_* or org_*_orbit collections allowed")
    try:
        from app.services.vectorstore import orbit_delete_points_by_source_id
        deleted = orbit_delete_points_by_source_id(collection_name=name, source_id=source_id)
        return {"success": True, "deleted": deleted}
    except Exception as e:
        logger.error(f"Orbit delete-by-source error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


# ---------- Endpoints ----------

@router.post("/index")
async def orbit_index(request: OrbitIndexRequest):
    """Index Orbit documents into a user-specific vector collection."""
    try:
        from app.services.vectorstore import vector_store

        ids = [doc.id for doc in request.documents]
        texts = [doc.text for doc in request.documents]
        metadatas = [
            {
                "source": doc.source_name,
                "source_id": doc.source_id,
                "source_type": doc.source_type,
            }
            for doc in request.documents
        ]

        vector_store.upsert_documents(request.collection_name, ids, texts, metadatas, api_key=request.llm_api_key or None)
        logger.info(
            f"Orbit indexed {len(request.documents)} documents into '{request.collection_name}'"
        )
        return {"success": True, "indexed": len(request.documents)}
    except Exception as e:
        logger.error(f"Orbit index error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


ORBIT_FILE_MAX_BYTES = min(
    100 * 1024 * 1024,
    int(os.environ.get("ORBIT_FILE_MAX_MB", "10")) * 1024 * 1024,
)


@router.post("/parse-and-index")
async def orbit_parse_and_index(request: OrbitParseAndIndexRequest):
    """Parse a base64-encoded file (PDF, DOCX, PPTX, XLSX, HTML, CSV, TXT, MD), chunk it, and index into Orbit collection."""
    try:
        # Decode file
        try:
            content = base64.b64decode(request.content_base64)
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid base64 content")

        if len(content) > ORBIT_FILE_MAX_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"File too large. Maximum size is {ORBIT_FILE_MAX_BYTES // (1024 * 1024)}MB.",
            )

        # Extract text (Phase 1.3: multi-format: PDF, DOCX, PPTX, XLSX, HTML, CSV, TXT, MD)
        text = parse_document(content, request.filename)
        if not text.strip():
            raise HTTPException(status_code=422, detail="No text could be extracted from the file")

        # Chunk (Phase 1.2: recursive/header-based strategies)
        chunk_results = chunk_for_indexing(text, filename=request.filename)
        if not chunk_results:
            raise HTTPException(status_code=422, detail="File content produced no indexable chunks")

        # Build document list
        from app.services.vectorstore import vector_store

        ids = [f"{request.source_id}_{i}" for i in range(len(chunk_results))]
        chunks = [c.text for c in chunk_results]
        metadatas = [
            {
                "source": request.source_name,
                "source_id": request.source_id,
                "source_type": "file",
                "chunk_index": c.chunk_index,
                "total_chunks": c.total_chunks,
                **({"section_title": c.section_title} if c.section_title else {}),
            }
            for c in chunk_results
        ]

        vector_store.upsert_documents(request.collection_name, ids, chunks, metadatas, api_key=request.llm_api_key or None)
        logger.info(
            f"Orbit parse-and-index: '{request.filename}' → {len(chunk_results)} chunks "
            f"in '{request.collection_name}'"
        )
        return {"success": True, "indexed": len(chunks)}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Orbit parse-and-index error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/search")
async def orbit_search(request: OrbitSearchRequest):
    """Search Orbit documents in a user-specific vector collection, returning full payload."""
    try:
        from app.config import settings
        from app.services.vectorstore import orbit_search_points, _qdrant_ensure_collection_http, VECTOR_SIZE

        try:
            _qdrant_ensure_collection_http(
                request.collection_name,
                VECTOR_SIZE,
                url=settings.qdrant_url,
                api_key=settings.qdrant_api_key or None,
            )
        except Exception:
            return {"results": []}

        results = orbit_search_points(
            collection_name=request.collection_name,
            query=request.query,
            limit=request.limit,
            filter_payload=request.filter_payload,
            llm_api_key=request.llm_api_key or None,
        )

        # Phase 1.5: Optional Cohere reranking (skipped if COHERE_API_KEY not set)
        try:
            from app.services.reranker import rerank
            results = rerank(request.query, results, top_n=request.limit, text_key="content")
        except Exception:
            pass  # Graceful degradation: return original order

        return {"results": results}
    except Exception as e:
        logger.error(f"Orbit search error: {e}")


class OrbitFederatedSearchRequest(BaseModel):
    collections: List[str]
    query: str
    limit: int = 10
    filter_payload: Optional[dict] = None
    use_rrf: bool = True
    rrf_k: int = 60
    rerank: bool = True


@router.post("/search/federated")
async def orbit_federated_search(request: OrbitFederatedSearchRequest):
    """
    Federated search across multiple collections with Reciprocal Rank Fusion (RRF).
    
    RRF combines results from multiple collections, giving higher scores to documents
    that appear highly ranked across multiple collections.
    
    Args:
        collections: List of collection names to search
        query: Search query
        limit: Max results to return (default 10)
        filter_payload: Optional filter (e.g., {"source_ids": ["id1", "id2"]})
        use_rrf: Use RRF fusion (default True), otherwise simple score merge
        rrf_k: RRF constant (default 60, higher = more emphasis on lower ranks)
        rerank: Apply Cohere reranking to final results (default True)
    
    Returns:
        {
            "results": [...],
            "collection_stats": {collection_name: {"searched": bool, "hits": int}},
            "total_searched": int,
            "fusion_method": "rrf" | "score"
        }
    """
    try:
        from app.services.vectorstore import federated_search

        if not request.collections or not request.query or not request.query.strip():
            return {
                "results": [],
                "collection_stats": {},
                "total_searched": 0,
                "fusion_method": "none",
            }

        result = federated_search(
            collections=request.collections,
            query=request.query,
            limit=request.limit * 2 if request.rerank else request.limit,
            filter_payload=request.filter_payload,
            use_rrf=request.use_rrf,
            rrf_k=request.rrf_k,
        )

        results = result.get("results", [])

        if request.rerank and results:
            try:
                from app.services.reranker import rerank
                results = rerank(request.query, results, top_n=request.limit, text_key="content")
            except Exception:
                results = results[:request.limit]
        else:
            results = results[:request.limit]

        return {
            "results": results,
            "collection_stats": result.get("collection_stats", {}),
            "total_searched": result.get("total_searched", 0),
            "fusion_method": result.get("fusion_method", "unknown"),
        }
    except Exception as e:
        logger.error(f"Orbit federated search error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


# ---------- Agent Run ----------

class OrbitAgentRunRequest(BaseModel):
    message: str
    history: Optional[List[dict]] = []
    collection_name: str
    agent_instructions: Optional[str] = ""
    tools: Optional[List[str]] = None  # e.g. ["search", "http", "salesforce", "jira", "github"]
    llm_provider: str
    llm_api_key: str
    llm_model: str
    filter_payload: Optional[dict] = None
    user_id: Optional[str] = None  # for Salesforce / connector tools
    node_api_url: Optional[str] = None
    internal_secret: Optional[str] = None
    salesforce_orgs: Optional[List[dict]] = None  # [{id, org_name}] for tool context
    connector_instances: Optional[dict] = None  # {"jira": "inst-id", "github": "inst-id"}


def _build_agent_tools(tool_names: List[str], connector_instances: Optional[dict] = None) -> List[dict]:
    """Build OpenAI tool definitions for search, http, salesforce, jira, github."""
    tools = []
    if "search" in tool_names:
        tools.append({
            "type": "function",
            "function": {
                "name": "search_knowledge_base",
                "description": "Search the user's knowledge base for relevant information. Use this when you need to find facts, documentation, or context from the indexed data.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "query": {"type": "string", "description": "Search query string"},
                        "limit": {"type": "integer", "description": "Max results (default 6)", "default": 6},
                    },
                    "required": ["query"],
                },
            },
        })
    if "http" in tool_names:
        tools.append({
            "type": "function",
            "function": {
                "name": "http_request",
                "description": "Make an HTTP request to fetch data from an API. Use for external lookups when knowledge base doesn't have the info.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "url": {"type": "string", "description": "Full URL to request"},
                        "method": {"type": "string", "enum": ["GET", "POST", "PUT", "PATCH", "DELETE"], "default": "GET"},
                        "body": {"type": "object", "description": "JSON body for POST/PUT/PATCH"},
                    },
                    "required": ["url"],
                },
            },
        })
    if "salesforce" in tool_names:
        tools.append({
            "type": "function",
            "function": {
                "name": "salesforce_query",
                "description": "Query or manage Salesforce data. Use when the user asks about CRM records, accounts, contacts, opportunities, or other Salesforce objects.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "org_id": {"type": "string", "description": "Salesforce org UUID (from available orgs)"},
                        "action": {"type": "string", "enum": ["query", "create", "update", "delete"], "default": "query"},
                        "object": {"type": "string", "description": "Object API name (Account, Contact, Opportunity, Lead, etc.)"},
                        "soql": {"type": "string", "description": "SOQL for query action, e.g. SELECT Id,Name FROM Account LIMIT 10"},
                        "record_id": {"type": "string", "description": "Record Id for update/delete"},
                        "data": {"type": "object", "description": "Fields for create/update"},
                    },
                    "required": ["org_id", "object"],
                },
            },
        })
    if "jira" in tool_names and connector_instances and connector_instances.get("jira"):
        tools.append({
            "type": "function",
            "function": {
                "name": "jira_search_issues",
                "description": "Search Jira issues by JQL. Use when the user asks about Jira tickets, issues, projects, or tasks.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "jql": {"type": "string", "description": "JQL query, e.g. project = MYPROJ ORDER BY updated DESC"},
                        "maxResults": {"type": "integer", "description": "Max results (default 20)", "default": 20},
                    },
                    "required": [],
                },
            },
        })
    if "github" in tool_names and connector_instances and connector_instances.get("github"):
        tools.append({
            "type": "function",
            "function": {
                "name": "github_fetch_issues",
                "description": "Fetch issues from a GitHub repository. Use when the user asks about GitHub issues.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "owner": {"type": "string", "description": "Repo owner"},
                        "repo": {"type": "string", "description": "Repository name"},
                        "maxResults": {"type": "integer", "description": "Max results (default 20)", "default": 20},
                    },
                    "required": ["owner", "repo"],
                },
            },
        })
        tools.append({
            "type": "function",
            "function": {
                "name": "github_fetch_pulls",
                "description": "Fetch pull requests from a GitHub repository. Use when the user asks about PRs.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "owner": {"type": "string", "description": "Repo owner"},
                        "repo": {"type": "string", "description": "Repository name"},
                        "maxResults": {"type": "integer", "description": "Max results (default 20)", "default": 20},
                    },
                    "required": ["owner", "repo"],
                },
            },
        })
    return tools


async def _execute_agent_tool(
    name: str,
    args: dict,
    collection_name: str,
    filter_payload: Optional[dict],
    user_id: Optional[str] = None,
    node_api_url: Optional[str] = None,
    internal_secret: Optional[str] = None,
    connector_instances: Optional[dict] = None,
    llm_api_key: Optional[str] = None,
) -> str:
    """Execute a single tool call and return result as string."""
    import json as _json
    if name == "search_knowledge_base":
        from app.config import settings
        from app.services.vectorstore import orbit_search_points, _qdrant_ensure_collection_http, VECTOR_SIZE
        query = (args.get("query") or "").strip()
        limit = int(args.get("limit") or 6)
        if not query:
            return "Error: query is required"
        try:
            _qdrant_ensure_collection_http(
                collection_name,
                VECTOR_SIZE,
                url=settings.qdrant_url,
                api_key=settings.qdrant_api_key or None,
            )
            results = orbit_search_points(
                collection_name=collection_name,
                query=query,
                limit=limit,
                filter_payload=filter_payload,
                llm_api_key=llm_api_key,
            )
            snippets = []
            for r in results:
                text = r.get("content", "")
                src = r.get("source_name", "Unknown")
                if text:
                    snippets.append(f"[{src}]\n{text[:800]}")
            return "\n\n".join(snippets) if snippets else "(no results)"
        except Exception as e:
            return f"Search error: {e}"

    if name == "http_request":
        import httpx
        url = (args.get("url") or "").strip()
        method = (args.get("method") or "GET").upper()
        body = args.get("body")
        if not url:
            return "Error: url is required"
        try:
            async with httpx.AsyncClient(timeout=30) as http:
                if method == "GET":
                    resp = await http.get(url)
                elif method == "POST":
                    resp = await http.post(url, json=body or {})
                elif method == "PUT":
                    resp = await http.put(url, json=body or {})
                elif method == "PATCH":
                    resp = await http.patch(url, json=body or {})
                elif method == "DELETE":
                    resp = await http.delete(url)
                else:
                    resp = await http.get(url)
                preview = (resp.text or "")[:3000]
                return f"HTTP {resp.status_code}\n{preview}"
        except Exception as e:
            return f"HTTP error: {e}"

    if name == "salesforce_query":
        import httpx
        if not user_id or not node_api_url or not internal_secret:
            return "Salesforce tool not configured (missing user_id, node_api_url, or internal_secret)"
        org_id = (args.get("org_id") or "").strip()
        obj = (args.get("object") or "").strip()
        action = (args.get("action") or "query").lower()
        soql = (args.get("soql") or "").strip()
        record_id = (args.get("record_id") or "").strip()
        data = args.get("data") or {}
        if not org_id or not obj:
            return "Error: org_id and object are required"
        try:
            payload = {
                "user_id": user_id,
                "org_id": org_id,
                "action": action,
                "object": obj,
                "soql": soql or None,
                "record_id": record_id or None,
                "data": _json.dumps(data) if isinstance(data, dict) else str(data),
            }
            payload = {k: v for k, v in payload.items() if v is not None}
            async with httpx.AsyncClient(timeout=30) as http:
                resp = await http.post(
                    f"{node_api_url.rstrip('/')}/api/orbit/internal/execute-salesforce",
                    json=payload,
                    headers={"X-Internal-Secret": internal_secret, "Content-Type": "application/json"},
                )
            body_res = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
            if resp.status_code == 200:
                return str(body_res.get("output", body_res))[:3000]
            return f"Salesforce error {resp.status_code}: {body_res.get('error', resp.text)[:500]}"
        except Exception as e:
            return f"Salesforce error: {e}"

    if name == "jira_search_issues":
        import httpx
        if not user_id or not node_api_url or not internal_secret or not connector_instances:
            return "Jira tool not configured"
        inst_id = connector_instances.get("jira")
        if not inst_id:
            return "No Jira connector instance configured"
        try:
            async with httpx.AsyncClient(timeout=30) as http:
                resp = await http.post(
                    f"{node_api_url.rstrip('/')}/api/orbit/internal/execute-connector",
                    json={
                        "user_id": user_id,
                        "instance_id": inst_id,
                        "action_id": "search_issues",
                        "inputs": {"jql": args.get("jql", "order by updated DESC"), "maxResults": args.get("maxResults", 20)},
                    },
                    headers={"X-Internal-Secret": internal_secret, "Content-Type": "application/json"},
                )
            body_res = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
            if resp.status_code == 200:
                return str(body_res.get("output", body_res))[:3000]
            return f"Jira error {resp.status_code}: {body_res.get('error', resp.text)[:500]}"
        except Exception as e:
            return f"Jira error: {e}"

    if name in ("github_fetch_issues", "github_fetch_pulls"):
        import httpx
        if not user_id or not node_api_url or not internal_secret or not connector_instances:
            return "GitHub tool not configured"
        inst_id = connector_instances.get("github")
        if not inst_id:
            return "No GitHub connector instance configured"
        action_id = "fetch_issues" if name == "github_fetch_issues" else "fetch_pulls"
        try:
            async with httpx.AsyncClient(timeout=30) as http:
                resp = await http.post(
                    f"{node_api_url.rstrip('/')}/api/orbit/internal/execute-connector",
                    json={
                        "user_id": user_id,
                        "instance_id": inst_id,
                        "action_id": action_id,
                        "inputs": {
                            "owner": args.get("owner", ""),
                            "repo": args.get("repo", ""),
                            "maxResults": args.get("maxResults", 20),
                        },
                    },
                    headers={"X-Internal-Secret": internal_secret, "Content-Type": "application/json"},
                )
            body_res = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
            if resp.status_code == 200:
                return str(body_res.get("output", body_res))[:3000]
            return f"GitHub error {resp.status_code}: {body_res.get('error', resp.text)[:500]}"
        except Exception as e:
            return f"GitHub error: {e}"

    return f"Unknown tool: {name}"


@router.post("/agent/run")
async def orbit_agent_run(request: OrbitAgentRunRequest):
    """Run an Orbit agent: search the user's knowledge base, then generate a grounded answer.
    If tools are specified (e.g. ["search","http"]), uses tool-calling loop instead of search-first."""
    from app.services.llm_client import get_llm_client, llm_chat_completion_with_usage, llm_chat_completion_with_tools

    tool_names = request.tools or []
    use_tools = bool(tool_names and any(t in ("search", "http", "salesforce", "jira", "github") for t in tool_names))

    steps = []
    sources = []

    if use_tools:
        # Tool-calling mode: LLM decides when to search/http/jira/github
        tools_def = _build_agent_tools(tool_names, request.connector_instances)
        tool_desc = []
        if "search" in tool_names:
            tool_desc.append("search_knowledge_base (search the user's knowledge base)")
        if "http" in tool_names:
            tool_desc.append("http_request (call external APIs)")
        if "salesforce" in tool_names:
            tool_desc.append("salesforce_query (query/create/update Salesforce data)")
        if "jira" in tool_names and request.connector_instances and request.connector_instances.get("jira"):
            tool_desc.append("jira_search_issues (search Jira issues by JQL)")
        if "github" in tool_names and request.connector_instances and request.connector_instances.get("github"):
            tool_desc.append("github_fetch_issues, github_fetch_pulls (fetch GitHub issues and PRs)")
        tool_list = ", ".join(tool_desc) if tool_desc else "search and http"
        system_prompt = (request.agent_instructions or "").strip() or (
            f"You are a helpful enterprise knowledge assistant. You have access to tools: {tool_list}. "
            "Use search when you need info from the knowledge base. Use http for external APIs. "
            "Use salesforce_query when the user asks about CRM records, accounts, leads, opportunities, etc. "
            "Use jira_search_issues when the user asks about Jira tickets, issues, projects. "
            "Use github_fetch_issues or github_fetch_pulls when the user asks about GitHub issues or pull requests. "
            "Answer concisely and cite sources when available."
        )
        if "salesforce" in tool_names and request.salesforce_orgs:
            org_list = " ".join([f"id={o.get('id','')} name={o.get('org_name','')}" for o in request.salesforce_orgs[:5]])
            system_prompt += f"\n\nAvailable Salesforce orgs (use org_id when calling salesforce_query): {org_list}"
        messages = [{"role": "system", "content": system_prompt}]
        for h in (request.history or []):
            role = h.get("role", "user")
            content = h.get("content", "")
            if role in ("user", "assistant") and content:
                messages.append({"role": role, "content": content})
        messages.append({"role": "user", "content": request.message})

        llm_client = get_llm_client(request.llm_provider, request.llm_api_key)
        max_iterations = 8
        answer = ""
        usage_acc = [0, 0, None]  # input_tokens, output_tokens, model

        for iteration in range(max_iterations):
            steps.append({"step": "llm", "detail": f"LLM call {iteration + 1}"})
            result = await llm_chat_completion_with_tools(
                client=llm_client,
                model=request.llm_model,
                messages=messages,
                tools=tools_def,
                temperature=0.3,
                max_tokens=2048,
            )
            u = result.get("usage")
            if u:
                usage_acc[0] += u.get("input_tokens", 0)
                usage_acc[1] += u.get("output_tokens", 0)
                if u.get("model"):
                    usage_acc[2] = u["model"]
            tool_calls = result.get("tool_calls") or []
            content = result.get("content") or ""

            if not tool_calls:
                answer = content or "(No response)"
                steps.append({"step": "done", "detail": "Response generated"})
                break

            # Add assistant message with tool_calls (OpenAI format)
            assistant_msg = {"role": "assistant", "content": content or None}
            tc_list = []
            for tc in tool_calls:
                tid = getattr(tc, "id", None) or tc.get("id", "")
                fn = getattr(tc, "function", None) or tc.get("function", {})
                fname = fn.name if hasattr(fn, "name") else fn.get("name", "")
                fargs = fn.arguments if hasattr(fn, "arguments") else fn.get("arguments", "{}")
                tc_list.append({
                    "id": tid,
                    "type": "function",
                    "function": {"name": fname, "arguments": fargs},
                })
            assistant_msg["tool_calls"] = tc_list
            messages.append(assistant_msg)

            # Execute each tool and append tool results
            import json as _json
            for tc in tc_list:
                tid = tc["id"]
                fname = tc["function"]["name"]
                fargs_str = tc["function"]["arguments"]
                try:
                    fargs = _json.loads(fargs_str) if isinstance(fargs_str, str) else (fargs_str or {})
                except Exception:
                    fargs = {}
                tool_result = await _execute_agent_tool(
                    fname,
                    fargs,
                    request.collection_name,
                    request.filter_payload,
                    user_id=request.user_id,
                    node_api_url=request.node_api_url,
                    internal_secret=request.internal_secret,
                    connector_instances=request.connector_instances,
                    llm_api_key=getattr(request, "llm_api_key", None),
                )
                if fname == "search_knowledge_base" and "Search error" not in tool_result:
                    steps.append({"step": "tool_search", "detail": f"Found {len(tool_result)} chars"})
                messages.append({
                    "role": "tool",
                    "tool_call_id": tid,
                    "content": tool_result,
                })

        usage = {
            "input_tokens": usage_acc[0],
            "output_tokens": usage_acc[1],
            "model": usage_acc[2] or request.llm_model,
        }
        return {"answer": answer, "steps": steps, "sources": list(sources), "usage": usage}

    # Legacy mode: search first, then LLM (no tool calling)
    # Use HTTP-only for Qdrant (no Python client) so we avoid client.search / client API issues
    from app.config import settings
    from app.services.vectorstore import orbit_search_points, _qdrant_ensure_collection_http, VECTOR_SIZE

    steps.append({"step": "search", "detail": f"Searching knowledge base for: {request.message}"})
    context_chunks = []
    try:
        _qdrant_ensure_collection_http(
            request.collection_name,
            VECTOR_SIZE,
            url=settings.qdrant_url,
            api_key=settings.qdrant_api_key or None,
        )
        results = orbit_search_points(
            collection_name=request.collection_name,
            query=request.message,
            limit=4,
            filter_payload=request.filter_payload,
            llm_api_key=getattr(request, "llm_api_key", None),
        )
        for r in results:
            text = r.get("content", "")
            if text:
                src = r.get("source_name", "Unknown")
                src_id = r.get("source_id", "")
                context_chunks.append({"text": text, "source": src, "source_id": src_id})
                if src_id and src_id not in sources:
                    sources.append(src_id)
        steps.append({"step": "search_done", "detail": f"Found {len(context_chunks)} relevant passages"})
    except Exception as e:
        logger.warning(f"Orbit agent search failed (continuing without context): {e}")
        steps.append({"step": "search_skipped", "detail": f"No indexed knowledge available: {e}"})

    context_text = ""
    if context_chunks:
        # Cap total context size to reduce prompt tokens and speed up LLM (max ~600 chars per chunk)
        max_chunk_chars = 600
        max_total_context_chars = 2800
        parts = []
        total = 0
        for c in context_chunks:
            text = (c["text"] or "")[:max_chunk_chars]
            if not text:
                continue
            part = f"[Source: {c['source']}]\n{text}"
            if total + len(part) > max_total_context_chars:
                part = part[: max(0, max_total_context_chars - total)]
            if part:
                parts.append(part)
                total += len(part)
            if total >= max_total_context_chars:
                break
        context_text = "\n\n".join(parts)

    system_prompt = request.agent_instructions.strip() if request.agent_instructions else (
        "You are a helpful enterprise knowledge assistant. Answer the user's question using the provided context. "
        "If the context doesn't contain enough information, say so clearly. Be concise and accurate."
    )

    if context_text:
        system_prompt += (
            "\n\n## Relevant Knowledge Base Excerpts\n\n"
            + context_text
        )

    messages = [{"role": "system", "content": system_prompt}]
    for h in (request.history or []):
        role = h.get("role", "user")
        content = h.get("content", "")
        if role in ("user", "assistant") and content:
            messages.append({"role": role, "content": content})
    messages.append({"role": "user", "content": request.message})

    steps.append({"step": "generate", "detail": "Generating response with LLM"})

    try:
        llm_client = get_llm_client(request.llm_provider, request.llm_api_key)
        result = await llm_chat_completion_with_usage(
            client=llm_client,
            model=request.llm_model,
            messages=messages,
            temperature=0.3,
            max_tokens=1024,
        )
        answer = result["content"]
        usage = result.get("usage", {})
        steps.append({"step": "done", "detail": "Response generated", "tokens": usage})
        return {
            "answer": answer,
            "steps": steps,
            "sources": sources,
            "usage": {
                "input_tokens": usage.get("input_tokens", 0),
                "output_tokens": usage.get("output_tokens", 0),
                "model": usage.get("model") or request.llm_model,
            },
        }
    except Exception as e:
        logger.error(f"Orbit agent LLM call failed: {e}")
        raise HTTPException(status_code=500, detail=f"LLM error: {e}")


@router.post("/agent/run/stream/tools")
async def orbit_agent_run_stream_tools(request: OrbitAgentRunRequest):
    """Streaming tool-calling agent: emits SSE status events then streams final answer word by word."""
    import json as _json

    async def event_stream():
        from app.services.llm_client import get_llm_client, llm_chat_completion_with_tools
        tool_names = request.tools or []
        steps: list = []
        sources: list = []

        yield f"data: {_json.dumps({'type': 'status', 'message': 'Thinking\u2026'})}\n\n"
        try:
            tools_def = _build_agent_tools(tool_names, request.connector_instances)
            tool_desc = []
            if "search" in tool_names:
                tool_desc.append("search_knowledge_base")
            if "http" in tool_names:
                tool_desc.append("http_request")
            if "salesforce" in tool_names:
                tool_desc.append("salesforce_query")
            if "jira" in tool_names and request.connector_instances and request.connector_instances.get("jira"):
                tool_desc.append("jira_search_issues")
            if "github" in tool_names and request.connector_instances and request.connector_instances.get("github"):
                tool_desc.append("github_fetch_issues, github_fetch_pulls")
            tool_list = ", ".join(tool_desc) if tool_desc else "search and http"
            system_prompt = (request.agent_instructions or "").strip() or (
                f"You are a helpful enterprise knowledge assistant. You have access to tools: {tool_list}. "
                "Use search when you need info from the knowledge base. Use http for external APIs. "
                "Use salesforce_query when the user asks about CRM records, accounts, leads, opportunities, etc. "
                "Answer concisely and cite sources when available."
            )
            if "salesforce" in tool_names and request.salesforce_orgs:
                org_list = " ".join([f"id={o.get('id','')} name={o.get('org_name','')}" for o in request.salesforce_orgs[:5]])
                system_prompt += f"\n\nAvailable Salesforce orgs (use org_id when calling salesforce_query): {org_list}"
            messages = [{"role": "system", "content": system_prompt}]
            for h in (request.history or []):
                role = h.get("role", "user")
                content = h.get("content", "")
                if role in ("user", "assistant") and content:
                    messages.append({"role": role, "content": content})
            messages.append({"role": "user", "content": request.message})
            llm_client = get_llm_client(request.llm_provider, request.llm_api_key)
            max_iterations = 8
            answer = ""
            for iteration in range(max_iterations):
                steps.append({"step": "llm", "detail": f"LLM call {iteration + 1}"})
                result = await llm_chat_completion_with_tools(
                    client=llm_client,
                    model=request.llm_model,
                    messages=messages,
                    tools=tools_def,
                    temperature=0.3,
                    max_tokens=2048,
                )
                tool_calls = result.get("tool_calls") or []
                content = result.get("content") or ""
                if not tool_calls:
                    answer = content or "(No response)"
                    steps.append({"step": "done", "detail": "Response generated"})
                    yield f"data: {_json.dumps({'type': 'status', 'message': 'Generating response\u2026'})}\n\n"
                    # Stream answer word by word to give typing effect
                    words = answer.split(" ")
                    for word in words:
                        yield f"data: {_json.dumps({'type': 'chunk', 'content': word + ' '})}\n\n"
                        await asyncio.sleep(0.012)
                    yield f"data: {_json.dumps({'type': 'done', 'answer': answer, 'steps': steps, 'sources': list(sources)})}\n\n"
                    return
                # Build assistant message with tool_calls
                assistant_msg: dict = {"role": "assistant", "content": content or None}
                tc_list = []
                for tc in tool_calls:
                    tid = getattr(tc, "id", None) or tc.get("id", "")
                    fn = getattr(tc, "function", None) or tc.get("function", {})
                    fname = fn.name if hasattr(fn, "name") else fn.get("name", "")
                    fargs = fn.arguments if hasattr(fn, "arguments") else fn.get("arguments", "{}")
                    tc_list.append({"id": tid, "type": "function", "function": {"name": fname, "arguments": fargs}})
                assistant_msg["tool_calls"] = tc_list
                messages.append(assistant_msg)
                # Execute each tool and emit status
                for tc in tc_list:
                    fname = tc["function"]["name"]
                    fargs_str = tc["function"]["arguments"]
                    try:
                        fargs = _json.loads(fargs_str) if isinstance(fargs_str, str) else (fargs_str or {})
                    except Exception:
                        fargs = {}
                    if "salesforce" in fname:
                        yield f"data: {_json.dumps({'type': 'status', 'message': 'Querying Salesforce\u2026'})}\n\n"
                    elif "search" in fname:
                        yield f"data: {_json.dumps({'type': 'status', 'message': 'Searching knowledge base\u2026'})}\n\n"
                    elif "http" in fname:
                        yield f"data: {_json.dumps({'type': 'status', 'message': 'Fetching data\u2026'})}\n\n"
                    elif "jira" in fname:
                        yield f"data: {_json.dumps({'type': 'status', 'message': 'Querying Jira\u2026'})}\n\n"
                    elif "github" in fname:
                        yield f"data: {_json.dumps({'type': 'status', 'message': 'Fetching GitHub data\u2026'})}\n\n"
                    else:
                        yield f"data: {_json.dumps({'type': 'status', 'message': f'Running {fname}\u2026'})}\n\n"
                    tool_result = await _execute_agent_tool(
                        fname, fargs,
                        request.collection_name, request.filter_payload,
                        user_id=request.user_id,
                        node_api_url=request.node_api_url,
                        internal_secret=request.internal_secret,
                        connector_instances=request.connector_instances,
                        llm_api_key=getattr(request, "llm_api_key", None),
                    )
                    if fname == "search_knowledge_base" and "Search error" not in tool_result:
                        steps.append({"step": "tool_search", "detail": f"Found {len(tool_result)} chars"})
                    messages.append({"role": "tool", "tool_call_id": tc["id"], "content": tool_result})
            # Max iterations hit without a final answer
            if not answer:
                yield f"data: {_json.dumps({'type': 'done', 'answer': '(Max iterations reached without final answer)', 'steps': steps, 'sources': list(sources)})}\n\n"
        except Exception as e:
            logger.error(f"Orbit agent stream tools error: {e}")
            yield f"data: {_json.dumps({'type': 'error', 'message': str(e)})}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@router.post("/agent/run/stream")
async def orbit_agent_run_stream(request: OrbitAgentRunRequest):
    """Stream agent response (search-then-LLM mode only). Yields SSE: step, chunk, done."""
    from app.services.llm_client import get_llm_client, llm_chat_completion_stream

    tool_names = request.tools or []
    use_tools = bool(tool_names and any(t in ("search", "http", "salesforce", "jira", "github") for t in tool_names))
    if use_tools:
        raise HTTPException(
            status_code=400,
            detail="Streaming not supported for tool-calling agents. Use POST /orbit/agent/run instead.",
        )

    from app.config import settings
    from app.services.vectorstore import orbit_search_points, _qdrant_ensure_collection_http, VECTOR_SIZE

    steps = []
    sources = []
    steps.append({"step": "search", "detail": f"Searching knowledge base for: {request.message}"})

    context_chunks = []
    try:
        _qdrant_ensure_collection_http(
            request.collection_name,
            VECTOR_SIZE,
            url=settings.qdrant_url,
            api_key=settings.qdrant_api_key or None,
        )
        results = orbit_search_points(
            collection_name=request.collection_name,
            query=request.message,
            limit=4,
            filter_payload=request.filter_payload,
            llm_api_key=getattr(request, "llm_api_key", None),
        )
        for r in results:
            text = r.get("content", "")
            if text:
                src = r.get("source_name", "Unknown")
                src_id = r.get("source_id", "")
                context_chunks.append({"text": text, "source": src, "source_id": src_id})
                if src_id and src_id not in sources:
                    sources.append(src_id)
        steps.append({"step": "search_done", "detail": f"Found {len(context_chunks)} relevant passages"})
    except Exception as e:
        logger.warning(f"Orbit agent search failed (continuing without context): {e}")
        steps.append({"step": "search_skipped", "detail": f"No indexed knowledge available: {e}"})

    context_text = ""
    if context_chunks:
        max_chunk_chars = 600
        max_total_context_chars = 2800
        parts = []
        total = 0
        for c in context_chunks:
            text = (c["text"] or "")[:max_chunk_chars]
            if not text:
                continue
            part = f"[Source: {c['source']}]\n{text}"
            if total + len(part) > max_total_context_chars:
                part = part[: max(0, max_total_context_chars - total)]
            if part:
                parts.append(part)
                total += len(part)
            if total >= max_total_context_chars:
                break
        context_text = "\n\n".join(parts)

    system_prompt = request.agent_instructions.strip() if request.agent_instructions else (
        "You are a helpful enterprise knowledge assistant. Answer the user's question using the provided context. "
        "If the context doesn't contain enough information, say so clearly. Be concise and accurate."
    )
    if context_text:
        system_prompt += "\n\n## Relevant Knowledge Base Excerpts\n\n" + context_text

    messages = [{"role": "system", "content": system_prompt}]
    for h in (request.history or []):
        role = h.get("role", "user")
        content = h.get("content", "")
        if role in ("user", "assistant") and content:
            messages.append({"role": role, "content": content})
    messages.append({"role": "user", "content": request.message})

    steps.append({"step": "generate", "detail": "Generating response with LLM"})

    async def event_stream():
        try:
            for s in steps:
                yield f"data: {_json.dumps({'type': 'step', 'step': s})}\n\n"
            llm_client = get_llm_client(request.llm_provider, request.llm_api_key)
            full_content = ""
            stream_usage = {"input_tokens": 0, "output_tokens": 0, "model": request.llm_model}
            async for sse_line in llm_chat_completion_stream(
                client=llm_client,
                model=request.llm_model,
                messages=messages,
                temperature=0.3,
                max_tokens=1024,
            ):
                if sse_line.startswith("data: "):
                    obj = _json.loads(sse_line[6:].strip())
                    if obj.get("type") == "chunk" and obj.get("content"):
                        full_content += obj["content"]
                        yield f"data: {_json.dumps({'type': 'chunk', 'content': obj['content']})}\n\n"
                    elif obj.get("type") == "done":
                        stream_usage = obj.get("usage", stream_usage)
            steps.append({"step": "done", "detail": "Response generated"})
            yield f"data: {_json.dumps({'type': 'done', 'answer': full_content, 'steps': steps, 'sources': list(sources), 'usage': stream_usage})}\n\n"
        except Exception as e:
            logger.error(f"Orbit agent stream error: {e}")
            yield f"data: {_json.dumps({'type': 'error', 'message': str(e)})}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


# ---------- Workflow Execution ----------

class WorkflowStep(BaseModel):
    type: str  # "search" | "agent" | "transform" | "webhook"
    label: Optional[str] = None
    config: dict = {}


class OrbitWorkflowRunRequest(BaseModel):
    steps: List[WorkflowStep]
    trigger_input: Optional[str] = ""
    collection_name: str
    llm_provider: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_model: Optional[str] = None
    filter_payload: Optional[dict] = None  # ACL: {"source_ids": ["id1","id2"]}
    user_id: Optional[str] = None  # for Salesforce step callback
    node_api_url: Optional[str] = None
    internal_secret: Optional[str] = None
    workflows: Optional[Dict[str, List[dict]]] = None  # workflow_id -> list of step dicts for subflows
    parallel: Optional[bool] = False  # Phase 7: run independent steps in parallel (future)
    source_collection_map: Optional[Dict[str, str]] = None  # source_id -> collection_name (for per-source search)


def _label_to_slug(label: str) -> str:
    """Convert label to slug for {{steps.LabelSlug.output}} matching."""
    if not label:
        return ""
    s = str(label).strip().replace(" ", "_").replace("-", "_")
    return re.sub(r"[^a-zA-Z0-9_]", "", s)[:48] or "step"


def _interpolate(
    text: str,
    trigger_input: str,
    step_outputs: List[dict],
    extra: Optional[dict] = None,
) -> str:
    """Replace {{input}}, {{steps.N.output}}, {{steps.LabelSlug.output}}, and {{item}}/{{item_var}} placeholders."""
    if not isinstance(text, str):
        text = str(text)
    text = text.replace("{{input}}", trigger_input or "")
    for i, out in enumerate(step_outputs):
        text = text.replace(f"{{{{steps.{i}.output}}}}", str(out.get("output", "")))
    # Label-based: {{steps.LabelSlug.output}} — resolve by step label
    label_to_idx: Dict[str, int] = {}
    for out in step_outputs:
        idx = out.get("step", len(label_to_idx))
        lbl = out.get("label") or ""
        slug = _label_to_slug(lbl)
        if slug and slug not in label_to_idx:
            label_to_idx[slug] = idx
    for slug, idx in label_to_idx.items():
        if 0 <= idx < len(step_outputs):
            val = str(step_outputs[idx].get("output", ""))
            text = text.replace(f"{{{{steps.{slug}.output}}}}", val)
    if extra:
        for k, v in extra.items():
            text = text.replace(f"{{{{{k}}}}}", str(v) if v is not None else "")
    return text


@router.post("/workflow/run")
async def orbit_workflow_run(request: OrbitWorkflowRunRequest):
    """Execute an Orbit workflow step by step and return all step outputs."""
    from app.services.llm_client import get_llm_client, llm_chat_completion_with_usage
    from app.config import settings
    from app.services.vectorstore import orbit_search_points, _qdrant_ensure_collection_http, VECTOR_SIZE
    import json as _json

    if not request.steps:
        raise HTTPException(status_code=400, detail="Workflow has no steps")

    # Normalize to list of dicts so we can pass same shape for subflows
    steps_list = [
        s.model_dump() if hasattr(s, "model_dump") else (s if isinstance(s, dict) else {"type": getattr(s, "type", ""), "config": getattr(s, "config", None) or {}, "label": getattr(s, "label", "")})
        for s in request.steps
    ]
    usage_acc = [0, 0, None]  # input_tokens, output_tokens, model
    step_outputs = await _run_workflow_steps(
        request, steps_list, request.trigger_input or "", set(), usage_acc
    )
    final_output = step_outputs[-1]["output"] if step_outputs else ""
    usage = {
        "input_tokens": usage_acc[0],
        "output_tokens": usage_acc[1],
        "model": usage_acc[2] or getattr(request, "llm_model", None),
    }
    return {"step_outputs": step_outputs, "final_output": final_output, "usage": usage}


@router.post("/workflow/run/stream")
async def orbit_workflow_run_stream(request: OrbitWorkflowRunRequest):
    """SSE streaming version — emits one JSON event per step as each step completes."""
    import asyncio, json as _json
    from starlette.responses import StreamingResponse as _StreamingResponse

    if not request.steps:
        raise HTTPException(status_code=400, detail="Workflow has no steps")

    steps_list = [
        s.model_dump() if hasattr(s, "model_dump") else (s if isinstance(s, dict) else {"type": getattr(s, "type", ""), "config": getattr(s, "config", None) or {}, "label": getattr(s, "label", "")})
        for s in request.steps
    ]
    usage_acc = [0, 0, None]
    queue: asyncio.Queue = asyncio.Queue()
    _DONE = object()

    async def _runner():
        try:
            step_outputs = await _run_workflow_steps(
                request, steps_list, request.trigger_input or "", set(), usage_acc,
                on_step_queue=queue,
            )
            final_output = step_outputs[-1]["output"] if step_outputs else ""
            usage = {"input_tokens": usage_acc[0], "output_tokens": usage_acc[1], "model": usage_acc[2] or getattr(request, "llm_model", None)}
            queue.put_nowait({"__done": True, "final_output": final_output, "usage": usage})
        except Exception as exc:
            queue.put_nowait({"__error": str(exc)})
        finally:
            queue.put_nowait(_DONE)

    asyncio.create_task(_runner())

    async def _generate():
        yield "retry: 1000\n\n"
        while True:
            item = await queue.get()
            if item is _DONE:
                break
            yield f"data: {_json.dumps(item)}\n\n"

    return _StreamingResponse(_generate(), media_type="text/event-stream",
                               headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


def _step_attr(step: Any, key: str, default: Any = None) -> Any:
    """Get step attribute whether step is dict or object."""
    if isinstance(step, dict):
        return step.get(key, default)
    return getattr(step, key, default)


async def _run_workflow_steps(
    request: OrbitWorkflowRunRequest,
    steps: List[dict],
    trigger_input: str,
    running_workflow_ids: set,
    usage_acc: list,
    on_step_queue: Optional[object] = None,  # asyncio.Queue — receives step dicts as they complete
) -> List[dict]:
    """Run a list of workflow steps and return step_outputs. usage_acc = [input_tokens, output_tokens, model] mutated in place."""
    import asyncio as _asyncio
    from app.services.llm_client import get_llm_client, llm_chat_completion_with_usage
    from app.config import settings
    from app.services.vectorstore import orbit_search_points, _qdrant_ensure_collection_http, VECTOR_SIZE
    import json as _json

    # When streaming, use a custom list that pushes to the queue on every append
    # — zero changes needed to the 39 step_outputs.append() call-sites below
    if on_step_queue is not None:
        class _QList(list):
            def append(self, x: dict) -> None:  # type: ignore[override]
                super().append(x)
                try:
                    on_step_queue.put_nowait(x)
                except Exception:
                    pass
        step_outputs: List[dict] = _QList()
    else:
        step_outputs: List[dict] = []

    workflows_map = request.workflows or {}

    def _add_usage(u: Optional[dict]) -> None:
        if u:
            usage_acc[0] += u.get("input_tokens", 0)
            usage_acc[1] += u.get("output_tokens", 0)
            if u.get("model"):
                usage_acc[2] = u["model"]

    def _is_truthy(val: str) -> bool:
        if val is None or str(val).strip() == "":
            return False
        s = str(val).strip().lower()
        if s in ("false", "0", "no"):
            return False
        return True

    def _eval_expr(expr: str) -> bool:
        """Evaluate a simple comparison expression after interpolation.
        Supports: A == B, A != B, A contains B, A starts_with B, A > B, A < B.
        Falls back to _is_truthy for plain values.
        """
        # Do NOT strip the full expression before operator checks —
        # a leading space is meaningful when the left side is an empty
        # interpolation result (e.g. '{{input}} == billing' with "" input
        # becomes ' == billing'; stripping would drop the space before ==
        # and break the split).
        s = expr
        if " == " in s:
            left, right = s.split(" == ", 1)
            return left.strip().lower() == right.strip().lower()
        if " != " in s:
            left, right = s.split(" != ", 1)
            return left.strip().lower() != right.strip().lower()
        if " contains " in s:
            left, right = s.split(" contains ", 1)
            return right.strip().lower() in left.strip().lower()
        if " starts_with " in s:
            left, right = s.split(" starts_with ", 1)
            return left.strip().lower().startswith(right.strip().lower())
        if " > " in s:
            try:
                left, right = s.split(" > ", 1)
                return float(left.strip()) > float(right.strip())
            except (ValueError, TypeError):
                pass
        if " < " in s:
            try:
                left, right = s.split(" < ", 1)
                return float(left.strip()) < float(right.strip())
            except (ValueError, TypeError):
                pass
        return _is_truthy(s.strip())

    i = 0
    while i < len(steps):
        step = steps[i]
        step_type = _step_attr(step, "type") or ""
        cfg = _step_attr(step, "config") or {}
        if not isinstance(cfg, dict):
            cfg = {}
        label = (_step_attr(step, "label") or "").strip() or step_type

        # Emit "step_starting" event so the frontend can show a spinner on this node
        # await _asyncio.sleep(0) yields the event loop so the SSE generator flushes immediately
        if on_step_queue is not None:
            try:
                on_step_queue.put_nowait({"__starting": True, "step": i, "type": step_type, "label": label})
                await _asyncio.sleep(0)
            except Exception:
                pass

        run_if = (cfg.get("run_if") or "").strip()
        run_if_branch = (cfg.get("run_if_branch") or "").strip().lower()
        if run_if:
            # Special case: run_if == "switch" means check the last switch step's output
            if run_if == "switch" and run_if_branch and run_if_branch != "false":
                last_switch_output = next(
                    (s["output"] for s in reversed(step_outputs) if s.get("type") == "switch"), None
                )
                should_run = (last_switch_output is not None and str(last_switch_output).strip().lower() == run_if_branch)
            else:
                evaluated = _interpolate(run_if, trigger_input, step_outputs)
                should_run = _is_truthy(evaluated)
                if run_if_branch == "false":
                    should_run = not should_run
            if not should_run:
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": run_if, "output": "(skipped — condition false)"})
                i += 1
                continue

        try:
            if step_type == "workflow":
                workflow_id = (cfg.get("workflow_id") or "").strip()
                if not workflow_id:
                    step_outputs.append({"step": i, "type": step_type, "label": label,
                                         "input": "", "output": "(subflow skipped — no workflow_id)"})
                    i += 1
                    continue
                if workflow_id in running_workflow_ids:
                    step_outputs.append({"step": i, "type": step_type, "label": label,
                                         "input": workflow_id, "output": "(subflow skipped — recursion prevented)"})
                    i += 1
                    continue
                child_steps = workflows_map.get(workflow_id)
                if not child_steps:
                    step_outputs.append({"step": i, "type": step_type, "label": label,
                                         "input": workflow_id, "output": "(subflow not found)"})
                    i += 1
                    continue
                sub_input = _interpolate(cfg.get("trigger_input", "{{input}}"), trigger_input, step_outputs)
                child_outputs = await _run_workflow_steps(
                    request, child_steps, sub_input, running_workflow_ids | {workflow_id}, usage_acc
                )
                result = child_outputs[-1]["output"] if child_outputs else ""
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": sub_input[:500] if isinstance(sub_input, str) else str(sub_input)[:500],
                                     "output": result})
                i += 1
                continue

            if step_type == "condition":
                expr = _interpolate(cfg.get("expression", ""), trigger_input, step_outputs)
                op = (cfg.get("operator") or "not_empty").lower()
                val = (cfg.get("value") or "").strip()
                result = "false"
                if op == "not_empty":
                    result = "true" if _is_truthy(expr) else "false"
                elif op == "contains":
                    result = "true" if val and val in str(expr) else "false"
                elif op == "equals":
                    result = "true" if str(expr).strip() == val else "false"
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": expr[:200], "output": result})

            elif step_type == "loop":
                expr = _interpolate(cfg.get("array_expression", "[]"), trigger_input, step_outputs)
                item_var = (cfg.get("item_variable") or "item").strip()
                arr = []
                try:
                    parsed = _json.loads(expr) if isinstance(expr, str) else expr
                    arr = list(parsed) if isinstance(parsed, (list, tuple)) else []
                except Exception:
                    pass
                result = _json.dumps(arr) if arr else "[]"
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": expr[:200] if isinstance(expr, str) else str(expr)[:200],
                                     "output": result, "_loop_items": arr, "_item_var": item_var})
                loop_step_idx = len(step_outputs) - 1

                # Run sub-steps for each item (steps between this loop and next loop)
                body_end = i + 1
                while body_end < len(steps) and _step_attr(steps[body_end], "type") != "loop":
                    body_end += 1
                loop_results = []
                for idx, item in enumerate(arr):
                    item_extra = {item_var: _json.dumps(item) if not isinstance(item, str) else item, "item": _json.dumps(item) if not isinstance(item, str) else item}
                    iter_outputs = list(step_outputs)
                    for j in range(i + 1, body_end):
                        sub = steps[j]
                        sub_cfg = _step_attr(sub, "config") or {}
                        sub_label = _step_attr(sub, "label") or _step_attr(sub, "type")
                        if _step_attr(sub, "type") == "transform":
                            prompt = _interpolate(sub_cfg.get("prompt", "{{item}}"), trigger_input, iter_outputs, item_extra)
                            llm_client = get_llm_client(request.llm_provider, request.llm_api_key)
                            res = await llm_chat_completion_with_usage(
                                client=llm_client,
                                model=request.llm_model,
                                messages=[
                                    {"role": "system", "content": "You are a helpful assistant. Complete the task concisely."},
                                    {"role": "user", "content": prompt},
                                ],
                                temperature=0.3,
                                max_tokens=1500,
                            )
                            iter_outputs.append({"step": j, "type": _step_attr(sub, "type"), "label": sub_label,
                                                 "input": prompt[:200], "output": res["content"], "_loop_iter": idx})
                            _add_usage(res.get("usage"))
                            loop_results.append(res["content"])
                        elif _step_attr(sub, "type") == "search":
                            q = _interpolate(sub_cfg.get("query", "{{item}}"), trigger_input, iter_outputs, item_extra)
                            if not q.strip():
                                q = str(item)
                            limit = int(sub_cfg.get("limit", 5))
                            # Per-step source filter
                            _sub_src = sub_cfg.get("source_ids")
                            if _sub_src and isinstance(_sub_src, str):
                                try:
                                    _sub_src = _json.loads(_sub_src)
                                except Exception:
                                    _sub_src = None
                            _sub_filter = ({"source_ids": _sub_src} if _sub_src else request.filter_payload)
                            txt = "(no results)"
                            try:
                                _qdrant_ensure_collection_http(
                                    request.collection_name,
                                    VECTOR_SIZE,
                                    url=settings.qdrant_url,
                                    api_key=settings.qdrant_api_key or None,
                                )
                                res = orbit_search_points(
                                    collection_name=request.collection_name,
                                    query=q,
                                    limit=limit,
                                    filter_payload=_sub_filter,
                                    llm_api_key=getattr(request, "llm_api_key", None),
                                )
                                txt = "\n\n".join(
                                    f"[{r.get('source_name','')}] {(r.get('content','') or '')[:500]}"
                                    for r in res if r.get("content")
                                ) or "(no results)"
                            except Exception as se:
                                txt = f"(search error: {se})"
                            iter_outputs.append({"step": j, "type": _step_attr(sub, "type"), "label": sub_label,
                                                 "input": q, "output": txt, "_loop_iter": idx})
                            loop_results.append(txt)
                        elif _step_attr(sub, "type") == "agent":
                            msg = _interpolate(sub_cfg.get("message", "{{item}}"), trigger_input, iter_outputs, item_extra)
                            if not msg.strip():
                                msg = str(item)
                            context_text = ""
                            try:
                                _qdrant_ensure_collection_http(
                                    request.collection_name,
                                    VECTOR_SIZE,
                                    url=settings.qdrant_url,
                                    api_key=settings.qdrant_api_key or None,
                                )
                                res = orbit_search_points(
                                    collection_name=request.collection_name,
                                    query=msg,
                                    limit=5,
                                    filter_payload=request.filter_payload,
                                    llm_api_key=getattr(request, "llm_api_key", None),
                                )
                                context_text = "\n\n".join(
                                    f"[{r.get('source_name','')}] {r.get('content','')}"
                                    for r in res if r.get("content")
                                )
                            except Exception:
                                pass
                            system_msg = (sub_cfg.get("instructions") or "You are a helpful assistant.").strip()
                            if context_text:
                                system_msg += f"\n\n## Context\n{context_text}"
                            llm_client = get_llm_client(request.llm_provider, request.llm_api_key)
                            res = await llm_chat_completion_with_usage(
                                client=llm_client,
                                model=request.llm_model,
                                messages=[
                                    {"role": "system", "content": system_msg},
                                    {"role": "user", "content": msg},
                                ],
                                temperature=0.3,
                                max_tokens=2048,
                            )
                            iter_outputs.append({"step": j, "type": _step_attr(sub, "type"), "label": sub_label,
                                                 "input": msg, "output": res["content"], "_loop_iter": idx})
                            _add_usage(res.get("usage"))
                            loop_results.append(res["content"])
                        else:
                            out_str = str(item)
                            iter_outputs.append({"step": j, "type": _step_attr(sub, "type"), "label": sub_label,
                                                 "input": str(item)[:200], "output": out_str, "_loop_iter": idx})
                            loop_results.append(out_str)
                    step_outputs.extend(iter_outputs[len(step_outputs):])
                if loop_results:
                    step_outputs[loop_step_idx]["output"] = _json.dumps(loop_results)
                i = body_end
                continue

            elif step_type == "search":
                query_text = _interpolate(cfg.get("query", "{{input}}"), trigger_input, step_outputs)
                if not query_text.strip():
                    query_text = trigger_input
                limit = int(cfg.get("limit", 5))
                # Per-step source filter: step config source_ids overrides request-level filter_payload
                _step_src = cfg.get("source_ids")
                if _step_src:
                    if isinstance(_step_src, str):
                        try:
                            _step_src = _json.loads(_step_src)
                        except Exception:
                            _step_src = None
                _search_filter = ({"source_ids": _step_src} if _step_src else request.filter_payload)

                # Resolve which collections to search.
                # source_collection_map provides source_id -> collection_name mapping.
                # If specific source_ids are in the step config, use their collections.
                # Otherwise search all collections in the map (federated).
                scm = request.source_collection_map or {}
                search_collections: list = []  # list of (collection_name, source_ids_filter)
                if _step_src and scm:
                    # Group requested source_ids by their collection
                    col_to_srcs: Dict[str, list] = {}
                    for sid in _step_src:
                        col = scm.get(sid)
                        if col:
                            col_to_srcs.setdefault(col, []).append(sid)
                    for col, sids in col_to_srcs.items():
                        search_collections.append((col, {"source_ids": sids}))
                elif scm:
                    # No source filter — search all collections in the map
                    col_to_srcs: Dict[str, list] = {}
                    for sid, col in scm.items():
                        col_to_srcs.setdefault(col, []).append(sid)
                    for col, sids in col_to_srcs.items():
                        search_collections.append((col, {"source_ids": sids}))

                # Fallback: use the request-level collection_name if no map provided
                if not search_collections:
                    search_collections = [(request.collection_name, _search_filter)]

                results_text = ""
                try:
                    all_results = []
                    per_limit = max(limit, limit * 2 // max(len(search_collections), 1))
                    for col, filt in search_collections:
                        try:
                            _qdrant_ensure_collection_http(
                                col,
                                VECTOR_SIZE,
                                url=settings.qdrant_url,
                                api_key=settings.qdrant_api_key or None,
                            )
                            res = orbit_search_points(
                                collection_name=col,
                                query=query_text,
                                limit=per_limit,
                                filter_payload=filt,
                                llm_api_key=getattr(request, "llm_api_key", None),
                            )
                            all_results.extend(res)
                        except Exception:
                            pass
                    # Sort merged results by score descending, take top limit
                    all_results.sort(key=lambda r: r.get("score", 0), reverse=True)
                    all_results = all_results[:limit]
                    snippets = [
                        f"[{r.get('source_name', '')}] {(r.get('content', '') or '')[:500]}"
                        for r in all_results if r.get("content")
                    ]
                    results_text = "\n\n".join(snippets) if snippets else "(no results)"
                except Exception as se:
                    results_text = f"(search error: {se})"

                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": query_text, "output": results_text})

            elif step_type == "transform":
                prompt_template = cfg.get("prompt", "Summarize the following:\n\n{{steps.0.output}}")
                prompt = _interpolate(prompt_template, trigger_input, step_outputs)

                llm_client = get_llm_client(request.llm_provider, request.llm_api_key)
                result = await llm_chat_completion_with_usage(
                    client=llm_client,
                    model=request.llm_model,
                    messages=[
                        {"role": "system", "content": "You are a helpful assistant. Complete the task concisely."},
                        {"role": "user", "content": prompt},
                    ],
                    temperature=0.3,
                    max_tokens=1500,
                )
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": prompt, "output": result["content"]})
                _add_usage(result.get("usage"))

            elif step_type == "agent":
                message = _interpolate(cfg.get("message", "{{input}}"), trigger_input, step_outputs)
                if not message.strip():
                    message = trigger_input
                instructions = cfg.get("instructions", "")

                context_text = ""
                try:
                    _qdrant_ensure_collection_http(
                        request.collection_name,
                        VECTOR_SIZE,
                        url=settings.qdrant_url,
                        api_key=settings.qdrant_api_key or None,
                    )
                    results = orbit_search_points(
                        collection_name=request.collection_name,
                        query=message,
                        limit=5,
                        filter_payload=request.filter_payload,
                        llm_api_key=getattr(request, "llm_api_key", None),
                    )
                    context_text = "\n\n".join(
                        f"[{r.get('source_name', '')}] {r.get('content', '')}"
                        for r in results if r.get("content")
                    )
                except Exception:
                    pass

                system_msg = (instructions or "You are a helpful knowledge assistant.").strip()
                if context_text:
                    system_msg += f"\n\n## Knowledge Base Context\n{context_text}"

                llm_client = get_llm_client(request.llm_provider, request.llm_api_key)
                result = await llm_chat_completion_with_usage(
                    client=llm_client,
                    model=request.llm_model,
                    messages=[
                        {"role": "system", "content": system_msg},
                        {"role": "user", "content": message},
                    ],
                    temperature=0.3,
                    max_tokens=2048,
                )
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": message, "output": result["content"]})
                _add_usage(result.get("usage"))

            elif step_type in ("webhook", "http"):
                import httpx
                url = _interpolate(cfg.get("url", ""), trigger_input, step_outputs)
                method = (cfg.get("method", "POST") or "POST").upper()
                if method not in ("GET", "POST", "PUT", "PATCH", "DELETE"):
                    method = "POST"
                payload_template = cfg.get("payload", "{}")
                payload_str = _interpolate(payload_template, trigger_input, step_outputs)
                try:
                    payload_data = _json.loads(payload_str) if payload_str.strip() else {}
                except Exception:
                    payload_data = {"data": payload_str}
                headers = cfg.get("headers") or {}
                if isinstance(headers, str):
                    try:
                        headers = _json.loads(headers) if headers.strip() else {}
                    except Exception:
                        headers = {}
                else:
                    headers = dict(headers) if headers else {}

                # Phase 7: OAuth2 for HTTP — client_credentials grant
                oauth2_token_url = (cfg.get("oauth2_token_url") or "").strip()
                if oauth2_token_url and step_type == "http":
                    try:
                        client_id = _interpolate(cfg.get("oauth2_client_id") or "", trigger_input, step_outputs)
                        client_secret = _interpolate(cfg.get("oauth2_client_secret") or "", trigger_input, step_outputs)
                        scope = (cfg.get("oauth2_scope") or "").strip() or None
                        async with httpx.AsyncClient(timeout=15) as oauth_client:
                            oauth_body = {
                                "grant_type": "client_credentials",
                                "client_id": client_id,
                                "client_secret": client_secret,
                            }
                            if scope:
                                oauth_body["scope"] = scope
                            oauth_resp = await oauth_client.post(
                                oauth2_token_url,
                                data=oauth_body,
                                headers={"Content-Type": "application/x-www-form-urlencoded"},
                            )
                            if oauth_resp.is_success:
                                oauth_data = oauth_resp.json()
                                access_token = oauth_data.get("access_token") or oauth_data.get("accessToken")
                                if access_token:
                                    headers["Authorization"] = f"Bearer {access_token}"
                            else:
                                step_outputs.append({"step": i, "type": step_type, "label": label,
                                                     "input": "OAuth2 token", "output": f"OAuth2 error: {oauth_resp.status_code} {oauth_resp.text[:500]}"})
                                i += 1
                                continue
                    except Exception as oa:
                        step_outputs.append({"step": i, "type": step_type, "label": label,
                                             "input": "OAuth2 token", "output": f"OAuth2 error: {oa}"})
                        i += 1
                        continue

                http_result = "(not sent — no URL configured)"
                if url:
                    try:
                        async with httpx.AsyncClient(timeout=30) as http:
                            req_headers = {"Content-Type": "application/json", **{k: str(v) for k, v in headers.items()}}
                            if method == "GET":
                                resp = await http.get(url, params=payload_data, headers=req_headers)
                            elif method == "POST":
                                resp = await http.post(url, json=payload_data, headers=req_headers)
                            elif method == "PUT":
                                resp = await http.put(url, json=payload_data, headers=req_headers)
                            elif method == "PATCH":
                                resp = await http.patch(url, json=payload_data, headers=req_headers)
                            else:
                                resp = await http.delete(url, headers=req_headers)
                            body_preview = (resp.text or "")[:2000]
                            http_result = f"HTTP {resp.status_code}\n{body_preview}"
                    except Exception as we:
                        http_result = f"Error: {we}"

                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": str(payload_data)[:500], "output": http_result})

            elif step_type == "graphql":
                import httpx
                url = _interpolate((cfg.get("url") or "").strip(), trigger_input, step_outputs)
                query_str = _interpolate(cfg.get("query", ""), trigger_input, step_outputs)
                vars_str = cfg.get("variables", "{}")
                try:
                    variables = _json.loads(_interpolate(vars_str, trigger_input, step_outputs)) if vars_str.strip() else {}
                except Exception:
                    variables = {}
                headers_cfg = cfg.get("headers") or "{}"
                if isinstance(headers_cfg, str):
                    try:
                        headers = _json.loads(headers_cfg) if headers_cfg.strip() else {}
                    except Exception:
                        headers = {}
                else:
                    headers = dict(headers_cfg) if headers_cfg else {}

                graphql_result = "(not sent — no URL configured)"
                if url and query_str.strip():
                    try:
                        payload_data = {"query": query_str.strip(), "variables": variables}
                        async with httpx.AsyncClient(timeout=30) as http:
                            req_headers = {"Content-Type": "application/json", **{k: str(v) for k, v in headers.items()}}
                            resp = await http.post(url, json=payload_data, headers=req_headers)
                            body_preview = (resp.text or "")[:2000]
                            graphql_result = f"HTTP {resp.status_code}\n{body_preview}"
                    except Exception as ge:
                        graphql_result = f"Error: {ge}"

                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": query_str[:300], "output": graphql_result})

            elif step_type == "embeddings":
                inp = _interpolate(cfg.get("input", "{{steps.0.output}}"), trigger_input, step_outputs)
                model_override = (cfg.get("model") or "").strip() or None
                vs_raw = (cfg.get("vector_size") or "").strip()
                vector_size = int(vs_raw) if vs_raw.isdigit() else None
                texts = []
                try:
                    parsed = _json.loads(inp) if isinstance(inp, str) else inp
                    texts = [str(t) for t in parsed] if isinstance(parsed, (list, tuple)) else [str(inp)]
                except Exception:
                    texts = [str(inp)]
                texts = [t for t in texts if (t or "").strip()]
                emb_result = "(Embeddings skipped: no input)"
                if texts:
                    try:
                        from app.services.vectorstore import _openai_embed_batch
                        vectors = _openai_embed_batch(texts, model=model_override, vector_size=vector_size)
                        emb_result = _json.dumps(vectors)
                    except Exception as ex:
                        emb_result = f"Error: {ex}"
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": str(inp)[:200], "output": emb_result})

            elif step_type == "text_moderation":
                inp = _interpolate(cfg.get("input", "{{steps.0.output}}"), trigger_input, step_outputs)
                text = str(inp).strip() if inp else ""
                mod_result = "(Moderation skipped: no input)"
                if text:
                    try:
                        from openai import OpenAI
                        from app.config import settings
                        client = OpenAI(api_key=settings.openai_api_key)
                        r = client.moderations.create(input=text)
                        res = r.results[0]
                        cs = getattr(res, "category_scores", None)
                        scores = cs.model_dump() if hasattr(cs, "model_dump") else (vars(cs) if cs else {})
                        out = {"flagged": res.flagged, "category_scores": scores}
                        mod_result = _json.dumps(out)
                    except Exception as ex:
                        mod_result = f"Error: {ex}"
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": text[:200], "output": mod_result})

            elif step_type == "postgres":
                conn_str = (cfg.get("connection_string") or "").strip()
                operation = (cfg.get("operation") or "query").lower()
                query_sql = _interpolate(cfg.get("query", ""), trigger_input, step_outputs)
                params_str = cfg.get("params", "[]")
                try:
                    params_list = _json.loads(_interpolate(params_str, trigger_input, step_outputs))
                    if not isinstance(params_list, list):
                        params_list = []
                except Exception:
                    params_list = []
                pg_result = "(PostgreSQL step skipped: no connection string)"
                if conn_str and query_sql.strip():
                    try:
                        import psycopg
                        async with await psycopg.AsyncConnection.connect(conn_str) as conn:
                            async with conn.cursor() as cur:
                                if operation == "query":
                                    await cur.execute(query_sql.strip(), params_list)
                                    rows = await cur.fetchall()
                                    cols = [d.name for d in cur.description] if cur.description else []
                                    out = [dict(zip(cols, r)) for r in rows]
                                    pg_result = _json.dumps(out)
                                else:
                                    await cur.execute(query_sql.strip(), params_list)
                                    await conn.commit()
                                    pg_result = _json.dumps({"rowcount": cur.rowcount, "status": "ok"})
                    except Exception as pe:
                        pg_result = f"Error: {pe}"
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": query_sql[:300], "output": pg_result})

            elif step_type == "redis":
                conn_url = (cfg.get("connection_url") or "redis://localhost:6379").strip()
                operation = (cfg.get("operation") or "get").lower()
                key_val = _interpolate(cfg.get("key", ""), trigger_input, step_outputs)
                value_val = _interpolate(cfg.get("value", ""), trigger_input, step_outputs)
                pattern_val = _interpolate(cfg.get("pattern", "*"), trigger_input, step_outputs)
                redis_result = "(Redis step skipped: no connection)"
                try:
                    import redis.asyncio as redis_async
                    client = redis_async.from_url(conn_url)
                    try:
                        if operation == "get":
                            out = await client.get(key_val)
                            redis_result = out.decode() if isinstance(out, bytes) else (str(out) if out is not None else "")
                        elif operation == "set":
                            await client.set(key_val, value_val)
                            redis_result = "OK"
                        elif operation == "delete":
                            n = await client.delete(key_val)
                            redis_result = _json.dumps({"deleted": n})
                        elif operation == "keys":
                            keys = await client.keys(pattern_val)
                            redis_result = _json.dumps([k.decode() if isinstance(k, bytes) else str(k) for k in keys])
                        else:
                            redis_result = f"Unknown operation: {operation}"
                    finally:
                        await client.aclose()
                except Exception as re:
                    redis_result = f"Error: {re}"
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": key_val or pattern_val, "output": redis_result})

            elif step_type == "salesforce":
                import httpx
                org_id = (cfg.get("org_id") or "").strip()
                action = (cfg.get("action") or "query").lower()
                obj = (cfg.get("object") or "").strip()
                soql_raw = _interpolate(cfg.get("soql", ""), trigger_input, step_outputs)
                record_id = _interpolate(cfg.get("record_id", ""), trigger_input, step_outputs).strip()
                data_raw = _interpolate(cfg.get("data", "{}"), trigger_input, step_outputs)
                node_url = (request.node_api_url or "").rstrip("/")
                secret = request.internal_secret or ""
                user_id = request.user_id or ""
                sf_result = "(Salesforce step skipped: configure node_api_url, internal_secret, user_id)"
                if node_url and secret and user_id and org_id and obj:
                    try:
                        # Special action: update_batch — parse prev step output as [{id, score, name, ...}]
                        # and update each record individually
                        if action == "update_batch":
                            prev_out_raw = step_outputs[-1]["output"] if step_outputs else ""
                            leads_to_update = []
                            try:
                                parsed_prev = _json.loads(prev_out_raw) if isinstance(prev_out_raw, str) else prev_out_raw
                                # Accept either a list directly or an object with .warm/.hot keys
                                if isinstance(parsed_prev, list):
                                    leads_to_update = parsed_prev
                                elif isinstance(parsed_prev, dict):
                                    leads_to_update = parsed_prev.get("hot", []) + parsed_prev.get("warm", [])
                            except Exception:
                                pass
                            update_results = []
                            for lead in leads_to_update:
                                lead_id = lead.get("id", "") if isinstance(lead, dict) else ""
                                if not lead_id or len(lead_id) < 15:
                                    update_results.append(f"SKIP {lead_id}: invalid ID")
                                    continue
                                # score can be in 'score' or 'Rating' field depending on LLM output
                                score = lead.get("score") or lead.get("Rating") or "" if isinstance(lead, dict) else ""
                                reason = lead.get("reason") or lead.get("Description") or "" if isinstance(lead, dict) else ""
                                # Use sf_fields from Code node if present (user-configurable per score)
                                # Otherwise fall back to defaults
                                sf_fields = lead.get("sf_fields") if isinstance(lead, dict) else None
                                if sf_fields and isinstance(sf_fields, dict):
                                    update_data = sf_fields
                                else:
                                    # Default update fields — includes Description from LLM reason
                                    update_data = {
                                        "Status": "Working",
                                        "Rating": score if score in ("Hot", "Warm", "Cold") else "Cold",
                                        "Description": f"AI Qualified: {reason}" if reason else "",
                                    }
                                try:
                                    async with httpx.AsyncClient(timeout=20) as http:
                                        resp2 = await http.post(
                                            f"{node_url}/api/orbit/internal/execute-salesforce",
                                            json={"user_id": user_id, "org_id": org_id, "action": "update",
                                                  "object": obj, "record_id": lead_id, "data": update_data},
                                            headers={"X-Internal-Secret": secret, "Content-Type": "application/json"},
                                        )
                                    body2 = resp2.json() if resp2.headers.get("content-type", "").startswith("application/json") else {}
                                    if resp2.status_code == 200:
                                        update_results.append(f"OK [{score}] {lead.get('name','?')} ({lead_id})")
                                    else:
                                        update_results.append(f"ERR {lead.get('name','?')}: {body2.get('error', resp2.text)[:200]}")
                                except Exception as ue:
                                    update_results.append(f"ERR {lead.get('name','?')}: {ue}")
                            sf_result = _json.dumps({
                                "updated": len([r for r in update_results if r.startswith("OK")]),
                                "total": len(leads_to_update),
                                "results": update_results
                            })
                        else:
                            payload = {
                                "user_id": user_id,
                                "org_id": org_id,
                                "action": action,
                                "object": obj,
                                "record_id": record_id or None,
                                "soql": soql_raw or None,
                                "data": data_raw if action in ("create", "update") else None,
                            }
                            payload = {k: v for k, v in payload.items() if v is not None}
                            async with httpx.AsyncClient(timeout=30) as http:
                                resp = await http.post(
                                    f"{node_url}/api/orbit/internal/execute-salesforce",
                                    json=payload,
                                    headers={"X-Internal-Secret": secret, "Content-Type": "application/json"},
                                )
                            body = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
                            if resp.status_code == 200:
                                sf_result = str(body.get("output", body))[:3000]
                            else:
                                sf_result = f"Error {resp.status_code}: {body.get('error', resp.text)[:500]}"
                    except Exception as se:
                        sf_result = f"Error: {se}"
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": f"{action} {obj}", "output": sf_result})

            elif step_type == "code":
                import httpx
                code_str = (cfg.get("code") or "return input;").strip()
                timeout_sec = int(cfg.get("timeout", 30))
                timeout_sec = max(1, min(60, timeout_sec))
                prev_out = step_outputs[-1]["output"] if step_outputs else trigger_input
                node_url = (request.node_api_url or "").rstrip("/")
                secret = request.internal_secret or ""
                code_result = "(Code step skipped: node_api_url not configured)"
                if node_url and secret:
                    try:
                        async with httpx.AsyncClient(timeout=timeout_sec + 5) as http:
                            resp = await http.post(
                                f"{node_url}/api/orbit/internal/execute-code",
                                json={
                                    "code": code_str,
                                    "input": prev_out,
                                    "steps": step_outputs,
                                    "timeout": timeout_sec,
                                },
                                headers={"X-Internal-Secret": secret, "Content-Type": "application/json"},
                            )
                        body = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
                        if resp.status_code == 200:
                            code_result = str(body.get("output", ""))
                        else:
                            code_result = f"Error {resp.status_code}: {body.get('error', resp.text)[:500]}"
                    except Exception as ce:
                        code_result = f"Error: {ce}"
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": code_str[:200], "output": code_result})

            elif step_type == "switch":
                inp = trigger_input if not step_outputs else str(step_outputs[-1].get("output", ""))
                branch = "default"
                n = 1
                while True:
                    raw_expr = cfg.get(f"rule{n}_expression", "")
                    if not raw_expr:
                        break
                    r = _interpolate(raw_expr, trigger_input, step_outputs)
                    if _eval_expr(r):
                        branch = str(n)
                        break
                    n += 1
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": inp[:200], "output": branch})

            elif step_type == "wait":
                import asyncio
                duration_ms = int(cfg.get("duration_ms", 1000))
                duration_ms = max(0, min(duration_ms, 300000))
                await asyncio.sleep(duration_ms / 1000.0)
                prev_out = step_outputs[-1]["output"] if step_outputs else trigger_input
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": f"{duration_ms}ms", "output": prev_out})

            elif step_type == "merge":
                mode = (cfg.get("mode") or "append").lower()
                inp_a = _interpolate(cfg.get("input_a", "{{steps.0.output}}"), trigger_input, step_outputs)
                inp_b = _interpolate(cfg.get("input_b", "{{steps.1.output}}"), trigger_input, step_outputs)
                try:
                    a = _json.loads(inp_a) if isinstance(inp_a, str) else inp_a
                except Exception:
                    a = inp_a
                try:
                    b = _json.loads(inp_b) if isinstance(inp_b, str) else inp_b
                except Exception:
                    b = inp_b
                if mode == "merge" and isinstance(a, dict) and isinstance(b, dict):
                    result_obj = {**a, **b}
                elif isinstance(a, list) and isinstance(b, list):
                    result_obj = a + b
                else:
                    result_obj = {"a": a, "b": b}
                result = _json.dumps(result_obj)
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": f"merge({mode})", "output": result})

            elif step_type == "send_email":
                import httpx
                to_addr = _interpolate(cfg.get("to", ""), trigger_input, step_outputs)
                subject = _interpolate(cfg.get("subject", ""), trigger_input, step_outputs)
                body_text = _interpolate(cfg.get("body", ""), trigger_input, step_outputs)
                node_url = (request.node_api_url or "").rstrip("/")
                secret = request.internal_secret or ""
                email_result = "(Email step skipped: node_api_url not configured)"
                if node_url and secret and to_addr:
                    try:
                        async with httpx.AsyncClient(timeout=15) as http:
                            resp = await http.post(
                                f"{node_url}/api/orbit/internal/execute-email",
                                json={"to": to_addr, "subject": subject or "(no subject)", "body": body_text},
                                headers={"X-Internal-Secret": secret, "Content-Type": "application/json"},
                            )
                        body = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
                        if resp.status_code == 200:
                            email_result = str(body.get("output", "Email sent"))
                        else:
                            email_result = f"Error {resp.status_code}: {body.get('error', resp.text)[:500]}"
                    except Exception as ee:
                        email_result = f"Error: {ee}"
                elif not to_addr:
                    email_result = "(Email step skipped: no recipient)"
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": f"to={to_addr}", "output": email_result})

            elif step_type == "send_slack":
                import httpx
                channel = _interpolate(cfg.get("channel", ""), trigger_input, step_outputs)
                msg = _interpolate(cfg.get("message", ""), trigger_input, step_outputs)
                node_url = (request.node_api_url or "").rstrip("/")
                secret = request.internal_secret or ""
                user_id = request.user_id or ""
                slack_result = "(Slack step skipped: node_api_url or user_id not configured)"
                if node_url and secret and user_id and channel and msg:
                    try:
                        async with httpx.AsyncClient(timeout=15) as http:
                            resp = await http.post(
                                f"{node_url}/api/orbit/internal/execute-slack",
                                json={"user_id": user_id, "channel": channel, "message": msg},
                                headers={"X-Internal-Secret": secret, "Content-Type": "application/json"},
                            )
                        body = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
                        if resp.status_code == 200:
                            slack_result = str(body.get("output", "Message sent"))
                        else:
                            slack_result = f"Error {resp.status_code}: {body.get('error', resp.text)[:500]}"
                    except Exception as se:
                        slack_result = f"Error: {se}"
                elif not channel or not msg:
                    slack_result = "(Slack step skipped: channel or message empty)"
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": f"channel={channel}", "output": slack_result})

            elif step_type == "connector_action":
                import httpx
                instance_id = (cfg.get("instance_id") or "").strip()
                action_id = (cfg.get("action_id") or "").strip()
                inputs_str = cfg.get("inputs", "{}")
                try:
                    inputs_raw = _json.loads(inputs_str) if isinstance(inputs_str, str) else (inputs_str or {})
                except Exception:
                    inputs_raw = {}
                inputs_resolved = {}
                for k, v in (inputs_raw.items() if isinstance(inputs_raw, dict) else []):
                    val_str = _interpolate(str(v) if not isinstance(v, (dict, list)) else _json.dumps(v), trigger_input, step_outputs)
                    try:
                        inputs_resolved[k] = _json.loads(val_str)
                    except Exception:
                        inputs_resolved[k] = val_str
                node_url = (request.node_api_url or "").rstrip("/")
                secret = request.internal_secret or ""
                user_id_req = request.user_id or ""
                out_msg = "(Connector step skipped: node_api_url or user_id not configured)"
                if node_url and secret and user_id_req and instance_id and action_id:
                    try:
                        async with httpx.AsyncClient(timeout=30) as http:
                            resp = await http.post(
                                f"{node_url}/api/orbit/internal/execute-connector",
                                json={"user_id": user_id_req, "instance_id": instance_id, "action_id": action_id, "inputs": inputs_resolved},
                                headers={"X-Internal-Secret": secret, "Content-Type": "application/json"},
                            )
                        body = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
                        if resp.status_code == 200:
                            out_msg = str(body.get("output", body.get("data", body)))[:5000]
                        else:
                            out_msg = f"Error {resp.status_code}: {(body.get('error') or resp.text)[:500]}"
                    except Exception as ex:
                        out_msg = f"Error: {ex}"
                elif not instance_id or not action_id:
                    out_msg = "(Connector step skipped: instance_id or action_id empty)"
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": f"action={action_id}", "output": out_msg})

            elif step_type == "set":
                fields_str = cfg.get("fields", "{}")
                try:
                    fields_raw = _json.loads(fields_str) if isinstance(fields_str, str) else (fields_str or {})
                except Exception:
                    fields_raw = {}
                result_obj = {}
                for k, expr in (fields_raw.items() if isinstance(fields_raw, dict) else []):
                    val = _interpolate(str(expr) if not isinstance(expr, (dict, list)) else _json.dumps(expr),
                                       trigger_input, step_outputs)
                    try:
                        result_obj[k] = _json.loads(val)
                    except Exception:
                        result_obj[k] = val
                result = _json.dumps(result_obj)
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": fields_str[:500], "output": result})

            elif step_type == "sort":
                expr = _interpolate(cfg.get("array_expression", "{{steps.0.output}}"), trigger_input, step_outputs)
                field = (cfg.get("field") or "").strip()
                direction = (cfg.get("direction") or "asc").lower()
                array_path = (cfg.get("path") or cfg.get("array_path") or "").strip()
                try:
                    parsed = _json.loads(expr) if isinstance(expr, str) else expr
                    if isinstance(parsed, dict) and array_path and array_path in parsed:
                        parsed = parsed[array_path]
                    arr = list(parsed) if isinstance(parsed, (list, tuple)) else []
                except Exception:
                    arr = []
                if arr and isinstance(arr[0], dict) and field:
                    def _sort_key(x):
                        v = x.get(field)
                        if v is None:
                            return ""
                        return str(v) if not isinstance(v, (int, float)) else v
                    arr = sorted(arr, key=_sort_key, reverse=(direction == "desc"))
                elif arr and not (arr and isinstance(arr[0], dict)):
                    arr = sorted(arr, key=lambda x: str(x) if x is not None else "", reverse=(direction == "desc"))
                result = _json.dumps(arr)
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": str(expr)[:200], "output": result})

            elif step_type == "rename_keys":
                inp = _interpolate(cfg.get("input", "{{steps.0.output}}"), trigger_input, step_outputs)
                path = (cfg.get("path") or "").strip()
                mappings_str = cfg.get("mappings", "{}")
                try:
                    mappings = _json.loads(mappings_str) if isinstance(mappings_str, str) else (mappings_str or {})
                except Exception:
                    mappings = {}
                if not isinstance(mappings, dict):
                    mappings = {}
                try:
                    data = _json.loads(inp) if isinstance(inp, str) else inp
                except Exception:
                    data = inp
                if isinstance(data, dict) and path and path in data:
                    data = data[path]
                if isinstance(data, list):
                    result_arr = []
                    for item in data:
                        if isinstance(item, dict) and mappings:
                            result_arr.append({mappings.get(k, k): v for k, v in item.items()})
                        else:
                            result_arr.append(item)
                    result = _json.dumps(result_arr)
                elif isinstance(data, dict) and mappings:
                    result = _json.dumps({mappings.get(k, k): v for k, v in data.items()})
                else:
                    result = _json.dumps(data) if not isinstance(data, str) else str(data)
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": str(inp)[:200], "output": result})

            elif step_type == "remove_duplicates":
                inp = _interpolate(cfg.get("input", "{{steps.0.output}}"), trigger_input, step_outputs)
                key_field = (cfg.get("key_field") or "id").strip()
                path = (cfg.get("path") or "").strip()
                try:
                    data = _json.loads(inp) if isinstance(inp, str) else inp
                except Exception:
                    data = []
                if isinstance(data, dict) and path and path in data:
                    data = data[path]
                arr = list(data) if isinstance(data, (list, tuple)) else []
                seen = set()
                out = []
                for item in arr:
                    if isinstance(item, dict):
                        k = item.get(key_field)
                        key = _json.dumps(k) if isinstance(k, (dict, list)) else (k if k is not None else id(item))
                    else:
                        key = str(item)
                    if key not in seen:
                        seen.add(key)
                        out.append(item)
                result = _json.dumps(out)
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": str(inp)[:200], "output": result})

            elif step_type == "aggregate":
                inp = _interpolate(cfg.get("input", "{{steps.0.output}}"), trigger_input, step_outputs)
                group_by = (cfg.get("group_by") or "").strip()
                path = (cfg.get("path") or "").strip()
                agg_str = cfg.get("aggregations", "[]")
                try:
                    agg_list = _json.loads(agg_str) if isinstance(agg_str, str) else (agg_str or [])
                except Exception:
                    agg_list = []
                if not isinstance(agg_list, list):
                    agg_list = []
                try:
                    data = _json.loads(inp) if isinstance(inp, str) else inp
                except Exception:
                    data = []
                if isinstance(data, dict) and path and path in data:
                    data = data[path]
                arr = list(data) if isinstance(data, (list, tuple)) else []
                if not arr or not isinstance(arr[0], dict):
                    result = _json.dumps([])
                    step_outputs.append({"step": i, "type": step_type, "label": label,
                                         "input": str(inp)[:200], "output": result})
                else:
                    from collections import defaultdict
                    groups = defaultdict(list)
                    for item in arr:
                        gk = item.get(group_by) if group_by else "__all__"
                        groups[gk].append(item)
                    out = []
                    for gk, items in groups.items():
                        row = {group_by: gk} if group_by else {}
                        for a in agg_list:
                            if not isinstance(a, dict):
                                continue
                            op = (a.get("op") or "").lower()
                            as_key = (a.get("as") or "result").strip()
                            field = (a.get("field") or "").strip()
                            if op == "count":
                                row[as_key] = len(items)
                            elif op == "sum" and field:
                                total = 0
                                for it in items:
                                    v = it.get(field)
                                    if isinstance(v, (int, float)):
                                        total += v
                                row[as_key] = total
                            elif op == "avg" and field:
                                total = 0
                                n = 0
                                for it in items:
                                    v = it.get(field)
                                    if isinstance(v, (int, float)):
                                        total += v
                                        n += 1
                                row[as_key] = total / n if n else 0
                            else:
                                row[as_key] = None
                        out.append(row)
                    result = _json.dumps(out)
                    step_outputs.append({"step": i, "type": step_type, "label": label,
                                         "input": str(inp)[:200], "output": result})

            elif step_type == "edit_fields":
                inp = _interpolate(cfg.get("input", "{{steps.0.output}}"), trigger_input, step_outputs)
                ops_str = cfg.get("operations", "[]")
                try:
                    ops_list = _json.loads(ops_str) if isinstance(ops_str, str) else (ops_str or [])
                except Exception:
                    ops_list = []
                if not isinstance(ops_list, list):
                    ops_list = []
                try:
                    data = _json.loads(inp) if isinstance(inp, str) else inp
                except Exception:
                    data = inp
                def _apply_ops(obj: dict, ops: list, interp_fn) -> dict:
                    out = dict(obj) if isinstance(obj, dict) else {}
                    for op_item in ops:
                        if not isinstance(op_item, dict):
                            continue
                        op = (op_item.get("op") or "").lower()
                        if op == "add":
                            k = op_item.get("key")
                            if k is not None:
                                v = op_item.get("value")
                                if isinstance(v, str) and ("{{" in v or "}}" in v):
                                    v = interp_fn(v)
                                out[k] = v
                        elif op == "rename":
                            old_k = op_item.get("old")
                            new_k = op_item.get("new")
                            if old_k is not None and new_k is not None and old_k in out:
                                out[new_k] = out.pop(old_k)
                        elif op == "remove":
                            k = op_item.get("key")
                            if k is not None and k in out:
                                del out[k]
                    return out
                _interp = lambda t: _interpolate(t, trigger_input, step_outputs)
                if isinstance(data, list):
                    out = [_apply_ops(item, ops_list, _interp) if isinstance(item, dict) else item for item in data]
                else:
                    out = _apply_ops(data, ops_list, _interp)
                result = _json.dumps(out)
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": str(inp)[:200], "output": result})

            elif step_type == "date_time":
                from datetime import datetime, timedelta
                inp = _interpolate(cfg.get("input", "{{steps.0.output}}"), trigger_input, step_outputs)
                operation = (cfg.get("operation") or "format").lower()
                fmt = (cfg.get("format") or "yyyy-MM-dd").strip()
                duration_str = (cfg.get("duration") or "P1D").strip()
                fm = {"yyyy": "%Y", "MM": "%m", "dd": "%d", "HH": "%H", "mm": "%M", "ss": "%S"}
                py_fmt = fmt
                for k, v in fm.items():
                    py_fmt = py_fmt.replace(k, v)
                result = ""
                try:
                    if operation == "parse":
                        dt = datetime.strptime(str(inp).strip(), py_fmt)
                        result = _json.dumps({"timestamp": dt.timestamp(), "iso": dt.isoformat()})
                    elif operation == "format":
                        dt = datetime.fromisoformat(str(inp).replace("Z", "+00:00")) if "T" in str(inp) or "-" in str(inp) else datetime.strptime(str(inp), py_fmt)
                        result = dt.strftime(py_fmt)
                    elif operation == "add_duration":
                        try:
                            dt = datetime.fromisoformat(str(inp).replace("Z", "+00:00"))
                        except Exception:
                            dt = datetime.strptime(str(inp).strip(), py_fmt)
                        d = duration_str.upper()
                        days, hours, mins, secs = 0, 0, 0, 0
                        import re as _re
                        m = _re.search(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?", d)
                        if m:
                            days = int(m.group(1) or 0)
                            hours = int(m.group(2) or 0)
                            mins = int(m.group(3) or 0)
                            secs = int(m.group(4) or 0)
                        dt = dt + timedelta(days=days, hours=hours, minutes=mins, seconds=secs)
                        result = dt.strftime(py_fmt)
                    else:
                        result = str(inp)
                except Exception as ex:
                    result = f"Error: {ex}"
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": str(inp)[:200], "output": result})

            elif step_type == "split_in_batches":
                inp = _interpolate(cfg.get("input", "{{steps.0.output}}"), trigger_input, step_outputs)
                path = (cfg.get("path") or "").strip()
                batch_size = int(cfg.get("batch_size") or 10)
                try:
                    data = _json.loads(inp) if isinstance(inp, str) else inp
                except Exception:
                    data = []
                if isinstance(data, dict) and path:
                    data = data.get(path, [])
                arr = list(data) if isinstance(data, (list, tuple)) else []
                batches = [arr[j:j + batch_size] for j in range(0, len(arr), batch_size)]
                result = _json.dumps(batches)
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": str(inp)[:200], "output": result})

            elif step_type == "function_item":
                inp = _interpolate(cfg.get("input", "{{steps.0.output}}"), trigger_input, step_outputs)
                path = (cfg.get("path") or "").strip()
                expression = (cfg.get("expression") or "item").strip()
                try:
                    data = _json.loads(inp) if isinstance(inp, str) else inp
                except Exception:
                    data = []
                if isinstance(data, dict) and path:
                    data = data.get(path, [])
                arr = list(data) if isinstance(data, (list, tuple)) else []
                safe_builtins = {"min": min, "max": max, "len": len, "str": str, "int": int, "float": float,
                                 "abs": abs, "sum": sum, "round": round, "bool": bool, "list": list, "dict": dict}
                out = []
                for idx, item in enumerate(arr):
                    try:
                        val = eval(expression, {"__builtins__": safe_builtins}, {"item": item, "idx": idx})
                        out.append(val)
                    except Exception as ex:
                        out.append(f"Error: {ex}")
                result = _json.dumps(out)
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": str(inp)[:200], "output": result})

            elif step_type == "mongodb":
                conn_str = (cfg.get("connection_string") or "").strip()
                db_name = (cfg.get("database") or "").strip()
                coll_name = (cfg.get("collection") or "").strip()
                operation = (cfg.get("operation") or "find").lower()
                query_str = _interpolate(cfg.get("query", "{}"), trigger_input, step_outputs)
                doc_str = _interpolate(cfg.get("document", "{}"), trigger_input, step_outputs)
                proj_str = _interpolate(cfg.get("projection", "{}"), trigger_input, step_outputs)
                mongo_result = "(MongoDB step skipped: no connection string or database/collection)"
                if conn_str and db_name and coll_name:
                    try:
                        import pymongo
                        client = pymongo.MongoClient(conn_str)
                        db = client[db_name]
                        coll = db[coll_name]
                        query = _json.loads(query_str) if query_str.strip() else {}
                        projection = _json.loads(proj_str) if proj_str.strip() else None
                        if operation == "find":
                            cur = coll.find(query, projection)
                            out = list(cur)
                            for d in out:
                                if "_id" in d:
                                    d["_id"] = str(d["_id"])
                            mongo_result = _json.dumps(out)
                        elif operation == "insert_one":
                            doc = _json.loads(doc_str) if doc_str.strip() else {}
                            r = coll.insert_one(doc)
                            mongo_result = _json.dumps({"inserted_id": str(r.inserted_id)})
                        elif operation == "update_one":
                            doc = _json.loads(doc_str) if doc_str.strip() else {}
                            r = coll.update_one(query, {"$set": doc})
                            mongo_result = _json.dumps({"modified_count": r.modified_count, "matched_count": r.matched_count})
                        elif operation == "delete_one":
                            r = coll.delete_one(query)
                            mongo_result = _json.dumps({"deleted_count": r.deleted_count})
                        elif operation == "count":
                            n = coll.count_documents(query)
                            mongo_result = _json.dumps({"count": n})
                        else:
                            mongo_result = f"Unknown operation: {operation}"
                        client.close()
                    except Exception as me:
                        mongo_result = f"Error: {me}"
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": query_str[:300], "output": mongo_result})

            else:
                step_outputs.append({"step": i, "type": step_type, "label": label,
                                     "input": "", "output": f"Unknown step type: {step_type}"})

        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Workflow step {i} ({step_type}) failed: {e}")
            step_outputs.append({"step": i, "type": step_type, "label": label,
                                  "input": "", "output": "", "error": str(e)})
            raise HTTPException(status_code=500, detail=f"Step {i} ({label}) failed: {e}")

        i += 1

    return step_outputs


# ---------- Advanced Agent Engine (Plan-Eval-Execute) ----------

class AdvancedAgentRunRequest(BaseModel):
    goal: str
    agent_name: str = "Knowledge Assistant"
    agent_instructions: str = "You are a helpful enterprise knowledge assistant."
    tools: Optional[List[str]] = None  # ["vector_search", "ask_knowledge_base", "summarize", "http_request"]
    allowed_topics: Optional[List[str]] = None
    blocked_topics: Optional[List[str]] = None
    max_steps: int = 10
    require_approval_for: Optional[List[str]] = None  # ["http_request"]
    collection_name: str
    llm_provider: str
    llm_api_key: str
    llm_model: str
    user_id: Optional[str] = None
    org_id: Optional[str] = None
    history: Optional[List[dict]] = []


@router.post("/agent/execute")
async def orbit_agent_execute(request: AdvancedAgentRunRequest):
    """
    Execute an agent task with Plan-Eval-Adapt-Execute loop.
    Returns structured result with steps, sources, and final answer.
    """
    try:
        from app.services.agent_engine import agent_engine, AgentConfig, AgentContext
        
        config = AgentConfig(
            name=request.agent_name,
            instructions=request.agent_instructions,
            tools=request.tools or [],
            allowed_topics=request.allowed_topics,
            blocked_topics=request.blocked_topics,
            max_steps=request.max_steps,
            require_approval_for=request.require_approval_for or [],
        )
        
        context = AgentContext(
            user_id=request.user_id or "anonymous",
            org_id=request.org_id,
            llm_provider=request.llm_provider,
            llm_api_key=request.llm_api_key,
            llm_model=request.llm_model,
            collection=request.collection_name,
        )
        
        result = await agent_engine.execute(
            goal=request.goal,
            config=config,
            context=context,
            history=request.history,
        )
        
        return result
    except Exception as e:
        logger.error(f"Advanced agent execute error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/agent/execute/stream")
async def orbit_agent_execute_stream(request: AdvancedAgentRunRequest):
    """
    Stream agent execution with Plan-Eval-Adapt-Execute loop.
    Yields SSE events for each phase: plan, step_start, step_complete, complete.
    """
    import json as _json
    
    async def event_generator():
        try:
            from app.services.agent_engine import agent_engine, AgentConfig, AgentContext
            
            config = AgentConfig(
                name=request.agent_name,
                instructions=request.agent_instructions,
                tools=request.tools or [],
                allowed_topics=request.allowed_topics,
                blocked_topics=request.blocked_topics,
                max_steps=request.max_steps,
                require_approval_for=request.require_approval_for or [],
            )
            
            context = AgentContext(
                user_id=request.user_id or "anonymous",
                org_id=request.org_id,
                llm_provider=request.llm_provider,
                llm_api_key=request.llm_api_key,
                llm_model=request.llm_model,
                collection=request.collection_name,
            )
            
            async for event in agent_engine.execute_stream(
                goal=request.goal,
                config=config,
                context=context,
                history=request.history,
            ):
                yield f"data: {_json.dumps(event)}\n\n"
                
        except Exception as e:
            logger.error(f"Advanced agent stream error: {e}")
            yield f"data: {_json.dumps({'type': 'error', 'error': str(e)})}\n\n"
    
    return StreamingResponse(event_generator(), media_type="text/event-stream")


@router.get("/agent/tools")
async def orbit_agent_tools():
    """List available agent tools with their schemas."""
    try:
        from app.services.agent_tools import tool_registry
        
        tools = tool_registry.list_tools()
        return {
            "tools": [
                {
                    "name": t.name,
                    "description": t.description,
                    "category": t.category.value,
                    "requires_approval": t.requires_approval,
                    "parameters": [
                        {
                            "name": p.name,
                            "type": p.type,
                            "description": p.description,
                            "required": p.required,
                        }
                        for p in t.parameters
                    ],
                }
                for t in tools
            ]
        }
    except Exception as e:
        logger.error(f"Agent tools list error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


# ---------- Knowledge Base Article Generation ----------

class OrbitArticleGenerateRequest(BaseModel):
    topic: str
    use_knowledge_base: bool = True
    collection_name: str
    llm_provider: str
    llm_api_key: str
    llm_model: str
    filter_payload: Optional[dict] = None  # ACL: {"source_ids": ["id1","id2"]}


@router.post("/article/generate")
async def orbit_article_generate(request: OrbitArticleGenerateRequest):
    """Generate a structured knowledge base article from a topic, optionally grounded in indexed content."""
    from app.services.llm_client import get_llm_client, llm_chat_completion_with_usage
    from app.config import settings
    from app.services.vectorstore import orbit_search_points, _qdrant_ensure_collection_http, VECTOR_SIZE

    context_text = ""

    # Optionally retrieve relevant context from the user's knowledge base
    if request.use_knowledge_base:
        try:
            _qdrant_ensure_collection_http(
                request.collection_name,
                VECTOR_SIZE,
                url=settings.qdrant_url,
                api_key=settings.qdrant_api_key or None,
            )
            results = orbit_search_points(
                collection_name=request.collection_name,
                query=request.topic,
                limit=8,
                filter_payload=request.filter_payload,
                llm_api_key=getattr(request, "llm_api_key", None),
            )
            snippets = [
                f"[{r.get('source_name', '')}] {r.get('content', '')}"
                for r in results if r.get("content")
            ]
            context_text = "\n\n".join(snippets)
            logger.info(f"Article generation: found {len(snippets)} context snippets for topic '{request.topic}'")
        except Exception as e:
            logger.warning(f"Article generation: KB search failed, generating without context: {e}")

    system_prompt = (
        "You are an expert technical writer creating well-structured knowledge base articles. "
        "Write in clear, professional markdown. Structure the article with:\n"
        "- A concise H1 title on the first line (starting with #)\n"
        "- An executive summary paragraph\n"
        "- Relevant H2 sections covering key aspects\n"
        "- Practical examples or steps where appropriate\n"
        "- A brief conclusion\n\n"
        "The article should be comprehensive but concise (400-800 words)."
    )

    if context_text:
        system_prompt += (
            "\n\n## Relevant Knowledge Base Content\n\n"
            "Use the following content from the knowledge base to ground your article:\n\n"
            + context_text
        )

    user_prompt = f"Write a knowledge base article about: {request.topic}"

    try:
        llm_client = get_llm_client(request.llm_provider, request.llm_api_key)
        result = await llm_chat_completion_with_usage(
            client=llm_client,
            model=request.llm_model,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.4,
            max_tokens=2000,
        )
        raw_content = result["content"].strip()

        # Extract title from first H1 line, fallback to topic
        lines = raw_content.splitlines()
        title = request.topic
        content_body = raw_content
        if lines and lines[0].startswith("# "):
            title = lines[0][2:].strip()
            content_body = "\n".join(lines[1:]).strip()

        return {"title": title, "content": content_body}
    except Exception as e:
        logger.error(f"Article generation failed: {e}")
        raise HTTPException(status_code=500, detail=f"Article generation failed: {e}")


# ---------- Ask (RAG Q&A) ----------

class OrbitAskRequest(BaseModel):
    query: str
    collection_name: str
    limit: int = 6
    history: Optional[List[dict]] = []  # [{question: str, answer: str}, ...]
    llm_provider: str
    llm_api_key: str
    llm_model: str
    filter_payload: Optional[dict] = None  # ACL: {"source_ids": ["id1","id2"]}


@router.post("/ask")
async def orbit_ask(request: OrbitAskRequest):
    """RAG Q&A: retrieve relevant chunks from the knowledge base, then synthesize a grounded answer."""
    from app.services.llm_client import get_llm_client, llm_chat_completion_with_usage
    from app.config import settings
    from app.services.vectorstore import orbit_search_points, _qdrant_ensure_collection_http, VECTOR_SIZE

    # Step 1: Retrieve relevant chunks
    chunks = []
    try:
        _qdrant_ensure_collection_http(
            request.collection_name,
            VECTOR_SIZE,
            url=settings.qdrant_url,
            api_key=settings.qdrant_api_key or None,
        )
        results = orbit_search_points(
            collection_name=request.collection_name,
            query=request.query,
            limit=request.limit,
            filter_payload=request.filter_payload,
            llm_api_key=getattr(request, "llm_api_key", None),
        )
        chunks = [r for r in results if r.get("content")]
    except Exception as e:
        logger.warning(f"Orbit ask: vector search failed: {e}")

    if not chunks:
        return {
            "answer": "I couldn't find any relevant information in your knowledge base to answer that question. Try adding more data sources or rephrasing your question.",
            "sources": [],
            "chunks": [],
            "chunks_used": 0,
            "suggestions": [],
        }

    # Step 2: Build context with source attributions
    seen_sources: list = []
    context_parts = []
    for i, chunk in enumerate(chunks):
        src = chunk["source_name"]
        context_parts.append(f"[{i+1}] Source: {src}\n{chunk['content']}")
        if src not in seen_sources:
            seen_sources.append(src)

    context_text = "\n\n---\n\n".join(context_parts)

    system_prompt = (
        "You are a precise enterprise knowledge assistant. Answer the user's question "
        "using ONLY the provided context excerpts. "
        "Cite sources inline using bracket notation: [1], [2], etc., matching the context numbers. "
        "Include at least one citation per main claim. "
        "If the context doesn't contain enough information, say so and do not invent facts. "
        "Keep the answer concise (2-4 paragraphs max) and well-structured.\n\n"
        f"## Context from Knowledge Base\n\n{context_text}"
    )

    # Step 3: Synthesize answer (include conversation history for follow-up context)
    history_messages = []
    for turn in (request.history or []):
        q = turn.get("question", "")
        a = turn.get("answer", "")
        if q and a:
            history_messages.append({"role": "user", "content": q})
            history_messages.append({"role": "assistant", "content": a})

    import json as _json

    llm_client = get_llm_client(request.llm_provider, request.llm_api_key)

    async def _answer_call():
        return await llm_chat_completion_with_usage(
            client=llm_client,
            model=request.llm_model,
            messages=[
                {"role": "system", "content": system_prompt},
                *history_messages,
                {"role": "user", "content": request.query},
            ],
            temperature=0.2,
            max_tokens=1024,
        )

    async def _suggestions_call(answered_text: str = ""):
        """Generate 3 short follow-up question suggestions after we have the answer."""
        try:
            user_content = (
                f"Question asked: {request.query}\n\n"
                + (f"Answer given: {answered_text[:500]}\n\n" if answered_text else "")
                + "Generate 3 follow-up questions."
            )
            res = await llm_chat_completion_with_usage(
                client=llm_client,
                model=request.llm_model,
                messages=[
                    {
                        "role": "system",
                        "content": (
                            "You generate follow-up questions for a knowledge base Q&A session. "
                            "Return ONLY a JSON array of exactly 3 short question strings (under 12 words each). "
                            "Make them specific, curious, and naturally follow from the question and answer. "
                            "Example: [\"What are the prerequisites?\", \"How does this compare to X?\", \"Can you show an example?\"]"
                        ),
                    },
                    {"role": "user", "content": user_content},
                ],
                temperature=0.7,
                max_tokens=120,
            )
            raw = res["content"].strip()
            # Extract JSON array even if wrapped in markdown code fences
            if "```" in raw:
                raw = raw.split("```")[-2] if raw.count("```") >= 2 else raw.replace("```json", "").replace("```", "")
            suggestions = _json.loads(raw)
            if isinstance(suggestions, list):
                return [str(s) for s in suggestions[:3]]
        except Exception as se:
            logger.debug(f"Orbit ask suggestions call failed (non-fatal): {se}")
        return []

    try:
        answer_result = await _answer_call()
        answer = answer_result["content"]
        suggestions = await _suggestions_call(answer)
    except Exception as e:
        logger.error(f"Orbit ask LLM error: {e}")
        raise HTTPException(status_code=500, detail=f"LLM synthesis failed: {e}")

    main_usage = answer_result.get("usage") or {}
    return {
        "answer": answer,
        "sources": seen_sources,
        "chunks": chunks,
        "chunks_used": len(chunks),
        "suggestions": suggestions,
        "usage": {
            "input_tokens": main_usage.get("input_tokens", 0),
            "output_tokens": main_usage.get("output_tokens", 0),
            "model": main_usage.get("model"),
        },
    }


@router.post("/ask/stream")
async def orbit_ask_stream(request: OrbitAskRequest):
    """Stream RAG answer token-by-token, then send sources/chunks/suggestions in a final event."""
    from app.services.llm_client import get_llm_client, llm_chat_completion_stream, llm_chat_completion_with_usage
    from app.config import settings
    from app.services.vectorstore import orbit_search_points, _qdrant_ensure_collection_http, VECTOR_SIZE
    import json as _json

    chunks = []
    try:
        _qdrant_ensure_collection_http(
            request.collection_name,
            VECTOR_SIZE,
            url=settings.qdrant_url,
            api_key=settings.qdrant_api_key or None,
        )
        results = orbit_search_points(
            collection_name=request.collection_name,
            query=request.query,
            limit=request.limit,
            filter_payload=request.filter_payload,
            llm_api_key=getattr(request, "llm_api_key", None),
        )
        chunks = [r for r in results if r.get("content")]
    except Exception as e:
        logger.warning(f"Orbit ask stream: vector search failed: {e}")

    if not chunks:
        _empty_payload = _json.dumps({
            'type': 'done',
            'answer': "I couldn't find any relevant information in your knowledge base to answer that question.",
            'sources': [], 'chunks': [], 'chunks_used': 0, 'suggestions': [],
        })
        async def empty_stream():
            yield f"data: {_empty_payload}\n\n"
        return StreamingResponse(empty_stream(), media_type="text/event-stream")

    seen_sources = []
    context_parts = []
    for i, chunk in enumerate(chunks):
        src = chunk["source_name"]
        context_parts.append(f"[{i+1}] Source: {src}\n{chunk['content']}")
        if src not in seen_sources:
            seen_sources.append(src)
    context_text = "\n\n---\n\n".join(context_parts)
    system_prompt = (
        "You are a precise enterprise knowledge assistant. Answer the user's question using ONLY the provided context. "
        "Cite sources inline as [1], [2]. Include at least one citation per main claim. "
        "If the context doesn't contain enough information, say so.\n\n## Context\n\n" + context_text
    )
    history_messages = []
    for turn in (request.history or []):
        q, a = turn.get("question", ""), turn.get("answer", "")
        if q and a:
            history_messages.append({"role": "user", "content": q})
            history_messages.append({"role": "assistant", "content": a})

    llm_client = get_llm_client(request.llm_provider, request.llm_api_key)

    async def _suggestions_call(answered_text: str):
        try:
            res = await llm_chat_completion_with_usage(
                client=llm_client,
                model=request.llm_model,
                messages=[
                    {"role": "system", "content": "Return ONLY a JSON array of 3 short follow-up question strings. Example: [\"What are the prerequisites?\", \"How does this compare?\"]"},
                    {"role": "user", "content": f"Question: {request.query}\nAnswer: {answered_text[:400]}\nGenerate 3 follow-up questions."},
                ],
                temperature=0.7,
                max_tokens=120,
            )
            raw = res["content"].strip().replace("```json", "").replace("```", "").strip()
            suggestions = _json.loads(raw)
            return [str(s) for s in suggestions[:3]] if isinstance(suggestions, list) else []
        except Exception:
            return []

    async def event_stream():
        full_content = ""
        stream_usage = {"input_tokens": 0, "output_tokens": 0, "model": request.llm_model}
        try:
            async for sse_line in llm_chat_completion_stream(
                client=llm_client,
                model=request.llm_model,
                messages=[{"role": "system", "content": system_prompt}, *history_messages, {"role": "user", "content": request.query}],
                temperature=0.2,
                max_tokens=1024,
            ):
                if sse_line.startswith("data: "):
                    payload = sse_line[6:].strip()
                    if not payload:
                        continue
                    try:
                        obj = _json.loads(payload)
                        if obj.get("type") == "chunk" and obj.get("content"):
                            full_content += obj["content"]
                            yield sse_line
                        elif obj.get("type") == "done":
                            if obj.get("usage"):
                                stream_usage["input_tokens"] = obj["usage"].get("input_tokens", 0)
                                stream_usage["output_tokens"] = obj["usage"].get("output_tokens", 0)
                                stream_usage["model"] = obj["usage"].get("model") or request.llm_model
                            break
                        elif obj.get("type") == "error":
                            yield sse_line
                            return
                    except _json.JSONDecodeError:
                        yield sse_line
            suggestions = await _suggestions_call(full_content)
            yield f"data: {_json.dumps({'type': 'done', 'answer': full_content, 'sources': seen_sources, 'chunks': chunks, 'chunks_used': len(chunks), 'suggestions': suggestions, 'usage': stream_usage})}\n\n"
        except Exception as e:
            logger.error(f"Orbit ask stream error: {e}")
            yield f"data: {_json.dumps({'type': 'error', 'message': str(e)})}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


# ---------- LLM Transform (workflow node) ----------

class OrbitLLMTransformRequest(BaseModel):
    prompt: str
    llm_provider: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_model: Optional[str] = None
    max_tokens: int = 2000


@router.post("/llm-transform")
async def orbit_llm_transform(request: OrbitLLMTransformRequest):
    """Run a prompt through the LLM and return text output. Used by workflow llm_transform nodes."""
    from app.services.llm_client import get_llm_client, llm_chat_completion_with_usage
    from app.config import settings

    provider = request.llm_provider or settings.llm_provider
    api_key = request.llm_api_key or settings.openai_api_key
    model = request.llm_model or settings.openai_chat_model

    try:
        client = get_llm_client(provider, api_key)
        result = await llm_chat_completion_with_usage(
            client=client,
            model=model,
            messages=[{"role": "user", "content": request.prompt}],
            temperature=0.2,
            max_tokens=request.max_tokens,
        )
        return {"content": result.get("content", ""), "usage": result.get("usage", {})}
    except Exception as e:
        logger.error(f"LLM transform error: {e}")
        raise HTTPException(status_code=500, detail=str(e))
