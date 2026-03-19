"""
Vector store using Qdrant. Used for:
- Chat RAG: per-org Salesforce metadata (metadata_<slug>_<id> or org_<id>)
- Document store: global knowledge base (global_knowledge_base)
- Wisdom AI: per-org synced schema (wisdom_<slug>_<id> or wisdom_<id>)
"""
import json
import logging
import re
import uuid
from typing import List, Dict, Any, Optional, Tuple, Union

import httpx
from openai import OpenAI

from app.config import settings

logger = logging.getLogger(__name__)

VECTOR_SIZE = getattr(settings, "vector_size", 1536)
GLOBAL_DOCS_COLLECTION = "global_knowledge_base"
# Hybrid search (dense + sparse BM25): set QDRANT_HYBRID=true. Requires Qdrant 1.10+.
# When False, uses dense-only (compatible with Qdrant Cloud and older clients).
USE_HYBRID = getattr(settings, "qdrant_hybrid", False)
DENSE_VECTOR_NAME = "default"
SPARSE_VECTOR_NAME = "sparse"
SPARSE_MAX_INDICES = 1000
SPARSE_MODULO = 100_000


def _slug_from_org_name(org_name: str) -> str:
    """Human-readable slug for collection names, e.g. 'Gruve POC Org' -> 'gruve_poc_org'."""
    if not org_name or not org_name.strip():
        return ""
    slug = re.sub(r"[^a-z0-9]+", "_", org_name.lower().strip())
    return slug.strip("_")[:64]


def _short_org_id(org_id: str) -> str:
    """First 8 chars of org_id without dashes for uniqueness in collection names."""
    return (org_id or "").replace("-", "")[:8]


def _openai_embed(text: str) -> List[float]:
    """Single text embedding via OpenAI."""
    client = OpenAI(api_key=settings.openai_api_key)
    r = client.embeddings.create(
        model=settings.openai_embedding_model,
        input=text,
    )
    return r.data[0].embedding


def _openai_embed_batch(
    texts: List[str],
    model: Optional[str] = None,
    vector_size: Optional[int] = None,
    api_key: Optional[str] = None,
) -> List[List[float]]:
    """Batch embed (OpenAI accepts multiple inputs). Optionally use model/vector_size from Connect Vector config.
    api_key: if provided, overrides settings.openai_api_key (allows using user's LLM connector key)."""
    if not texts:
        return []
    embed_model = (model or getattr(settings, "openai_embedding_model", None) or "text-embedding-3-small").strip()
    dim = vector_size if vector_size is not None and vector_size > 0 else VECTOR_SIZE
    resolved_key = (api_key or "").strip() or settings.openai_api_key
    client = OpenAI(api_key=resolved_key)
    # Pass dimensions to OpenAI when vector_size is set (text-embedding-3-* supports this).
    kwargs: dict = {"model": embed_model, "input": texts}
    if vector_size is not None and vector_size > 0 and "text-embedding-3" in embed_model:
        kwargs["dimensions"] = vector_size
    r = client.embeddings.create(**kwargs)
    by_index = {e.index: e.embedding for e in r.data}
    return [by_index.get(i, [0.0] * dim) for i in range(len(texts))]


def _qdrant_base_url_and_headers(
    url: Optional[str] = None,
    api_key: Optional[str] = None,
) -> Tuple[str, Dict[str, str]]:
    """Resolve Qdrant base URL and request headers. Used by all raw HTTP calls."""
    base_url = (url or getattr(settings, "qdrant_url", None) or "").strip()
    if not base_url:
        raise RuntimeError("QDRANT_URL is not set (or pass url= for Connect Vector)")
    if "cloud.qdrant.io" in base_url and ":6333" not in base_url and base_url.rstrip("/").count(":") == 1:
        base_url = base_url.rstrip("/") + ":6333"
    base_url = base_url.rstrip("/")
    headers = {"Content-Type": "application/json"}
    key = api_key if api_key is not None else getattr(settings, "qdrant_api_key", None)
    if key:
        headers["api-key"] = key
    return base_url, headers


def _qdrant_delete_collection_http(
    collection_name: str,
    url: Optional[str] = None,
    api_key: Optional[str] = None,
) -> None:
    """Delete collection via raw HTTP. 404 is ignored. No qdrant_client used."""
    base_url, headers = _qdrant_base_url_and_headers(url=url, api_key=api_key)
    coll_url = f"{base_url}/collections/{collection_name}"
    with httpx.Client(timeout=30.0) as http_client:
        resp = http_client.delete(coll_url, headers=headers)
    if resp.status_code not in (200, 404):
        logger.warning(f"Qdrant delete collection {collection_name}: {resp.status_code} {resp.text}")
    elif resp.status_code == 200:
        logger.info(f"Deleted Qdrant collection (HTTP): {collection_name}")


def _qdrant_ensure_collection_http(
    collection_name: str,
    vector_size: int,
    url: Optional[str] = None,
    api_key: Optional[str] = None,
) -> None:
    """
    Create collection via raw HTTP if it does not exist. No qdrant_client used.
    Qdrant Cloud rejects PointStruct with extra keys; we never send sparse_vectors.
    """
    base_url, headers = _qdrant_base_url_and_headers(url=url, api_key=api_key)
    coll_url = f"{base_url}/collections/{collection_name}"
    with httpx.Client(timeout=30.0) as http_client:
        resp = http_client.get(coll_url, headers=headers)
        if resp.status_code == 200:
            return
        if resp.status_code != 404:
            raise RuntimeError(f"Qdrant get collection failed: {resp.status_code} {resp.text}")
        # Create: dense-only, no sparse
        create_body = {"vectors": {"size": vector_size, "distance": "Cosine"}}
        create_resp = http_client.put(coll_url, content=json.dumps(create_body), headers=headers)
        if create_resp.status_code not in (200, 201, 202):
            raise RuntimeError(f"Qdrant create collection failed: {create_resp.status_code} {create_resp.text}")
    logger.info(f"Created Qdrant collection (HTTP): {collection_name}")


def _qdrant_put_points(
    collection_name: str,
    points: List[Dict[str, Any]],
    wait: bool = True,
    url: Optional[str] = None,
    api_key: Optional[str] = None,
) -> None:
    """
    Upsert points via raw HTTP PUT. When USE_HYBRID, points may have vector as
    {default: dense, sparse: {indices, values}}; otherwise vector is a dense list.
    """
    base_url, headers = _qdrant_base_url_and_headers(url=url, api_key=api_key)
    put_url = f"{base_url}/collections/{collection_name}/points"
    if wait:
        put_url += "?wait=true"
    points_clean = []
    for p in points:
        v = p["vector"]
        if isinstance(v, dict):
            points_clean.append({"id": p["id"], "vector": v, "payload": dict(p.get("payload") or {})})
        else:
            points_clean.append({"id": p["id"], "vector": list(v), "payload": dict(p.get("payload") or {})})
    body = {"points": points_clean}
    with httpx.Client(timeout=120.0) as http_client:
        resp = http_client.put(put_url, content=json.dumps(body), headers=headers)
    if resp.status_code not in (200, 201, 202):
        raise RuntimeError(f"Qdrant upsert failed: {resp.status_code} {resp.text}")


def _qdrant_search_points_http(
    collection_name: str,
    vector: List[float],
    limit: int,
    url: Optional[str] = None,
    api_key: Optional[str] = None,
    filter_payload: Optional[Dict] = None,
) -> List[Dict[str, Any]]:
    """Search points by vector via Qdrant REST API. Returns list of {content, source_name, source_id, source_type, score}."""
    base_url, headers = _qdrant_base_url_and_headers(url=url, api_key=api_key)
    search_url = f"{base_url}/collections/{collection_name}/points/search"
    body: Dict[str, Any] = {
        "vector": vector,
        "limit": limit,
        "with_payload": True,
    }
    if filter_payload and isinstance(filter_payload.get("source_ids"), list) and filter_payload["source_ids"]:
        body["filter"] = {
            "must": [{
                "key": "source_id",
                "match": {"any": [str(s) for s in filter_payload["source_ids"]]},
            }],
        }
    with httpx.Client(timeout=30.0) as http_client:
        resp = http_client.post(search_url, content=json.dumps(body), headers=headers)
    if resp.status_code != 200:
        raise RuntimeError(f"Qdrant search failed: {resp.status_code} {resp.text}")
    data = resp.json()
    results = data.get("result", [])
    items = []
    for hit in results:
        payload = hit.get("payload") or {}
        score = hit.get("score", 0)
        items.append({
            "content": payload.get("text", ""),
            "source_name": payload.get("source", "Unknown"),
            "source_id": payload.get("source_id", ""),
            "source_type": payload.get("source_type", "text"),
            "score": round(float(score), 4),
        })
    return items


def _sparse_vector_from_text(text: str) -> Tuple[List[int], List[float]]:
    """Build a simple sparse vector from text (token counts) for hybrid search. Returns (indices, values)."""
    if not text or not text.strip():
        return [], []
    tokens = re.findall(r"\b\w+\b", text.lower())
    counts: Dict[int, float] = {}
    for t in tokens:
        idx = hash(t) % SPARSE_MODULO
        if idx < 0:
            idx += SPARSE_MODULO
        counts[idx] = counts.get(idx, 0.0) + 1.0
    sorted_items = sorted(counts.items(), key=lambda x: -x[1])[:SPARSE_MAX_INDICES]
    return [i for i, _ in sorted_items], [v for _, v in sorted_items]


def _safe_collection_name(org_id: str) -> str:
    return (org_id or "").replace("-", "_").replace(" ", "_")[:128]


def get_collection_name(scope: str, org_id: str, app: Optional[str] = None) -> str:
    """
    Org-level Qdrant collection naming (Phase 2.4).
    scope: 'shared' | 'app'
    org_id: organization id (required)
    app: when scope='app', e.g. 'orbit', 'wisdom'
    Returns: org_{org_id}_shared or org_{org_id}_{app}
    """
    if not org_id or not org_id.strip():
        raise ValueError("org_id is required for get_collection_name")
    safe = _safe_collection_name(org_id.strip())
    if scope == "app" and app:
        return f"org_{safe}_{app.strip().lower()}"
    return f"org_{safe}_shared"


def _to_qdrant_id(logical_id: str) -> uuid.UUID:
    """Convert a logical point ID string to a valid Qdrant point ID (UUID). Qdrant accepts only UUID or unsigned int."""
    return uuid.uuid5(uuid.NAMESPACE_DNS, logical_id)


def _metadata_and_wisdom_names(org_id: str, org_name: Optional[str] = None) -> Tuple[str, str]:
    """
    Return (metadata_collection_name, wisdom_collection_name).
    If org_name is provided, use readable names: metadata_{slug}_{short_id}, wisdom_{slug}_{short_id}.
    Otherwise use legacy: org_{safe_id}, wisdom_{safe_id}.
    """
    if org_name and _slug_from_org_name(org_name):
        slug = _slug_from_org_name(org_name)
        short_id = _short_org_id(org_id)
        return f"metadata_{slug}_{short_id}", f"wisdom_{slug}_{short_id}"
    safe = _safe_collection_name(org_id)
    return f"org_{safe}", f"wisdom_{safe}"


class VectorStoreManager:
    """Qdrant-based vector store for metadata, documents, and Wisdom AI. Optional url/api_key override for per-request (e.g. Qdrant Cloud)."""

    def __init__(self, url: Optional[str] = None, api_key: Optional[str] = None):
        self._client = None
        self._url = url
        self._api_key = api_key

    def _get_client(self):
        if self._client is None:
            try:
                from qdrant_client import QdrantClient
                from qdrant_client.http import models as qdrant_models
            except ImportError as e:
                raise RuntimeError(
                    "qdrant-client not installed. pip install qdrant-client"
                ) from e
            url = self._url if self._url is not None else settings.qdrant_url
            # Qdrant Cloud requires port 6333; console shows URL without port
            if url and "cloud.qdrant.io" in url and ":6333" not in url and url.rstrip("/").count(":") == 1:
                url = url.rstrip("/") + ":6333"
            kwargs = {"url": url}
            key = self._api_key if self._api_key is not None else getattr(settings, "qdrant_api_key", None)
            if key:
                kwargs["api_key"] = key
            self._client = QdrantClient(**kwargs)
            logger.info(f"Qdrant connected: {url}")
        return self._client

    def _ensure_collection(self, name: str, vector_size: int = VECTOR_SIZE):
        from qdrant_client.http import models as qdrant_models

        client = self._get_client()
        try:
            client.get_collection(name)
        except Exception:
            # Dense-only by default; when USE_HYBRID, add sparse for BM25 hybrid search
            if USE_HYBRID:
                try:
                    modifier = getattr(qdrant_models, "Modifier", None) or getattr(
                        qdrant_models, "SparseIndexModifier", None
                    )
                    sparse_kw: dict = {}
                    if modifier is not None and hasattr(modifier, "IDF"):
                        sparse_kw["modifier"] = modifier.IDF
                    client.create_collection(
                        collection_name=name,
                        vectors_config={DENSE_VECTOR_NAME: qdrant_models.VectorParams(
                            size=vector_size,
                            distance=qdrant_models.Distance.COSINE,
                        )},
                        sparse_vectors_config={
                            SPARSE_VECTOR_NAME: qdrant_models.SparseVectorParams(**sparse_kw)
                        },
                    )
                    logger.info(f"Created Qdrant collection (hybrid): {name}")
                except Exception as e:
                    logger.warning(f"Hybrid collection create failed, falling back to dense-only: {e}")
                    client.create_collection(
                        collection_name=name,
                        vectors_config=qdrant_models.VectorParams(
                            size=vector_size,
                            distance=qdrant_models.Distance.COSINE,
                        ),
                    )
                    logger.info(f"Created Qdrant collection (dense-only): {name}")
            else:
                client.create_collection(
                    collection_name=name,
                    vectors_config=qdrant_models.VectorParams(
                        size=vector_size,
                        distance=qdrant_models.Distance.COSINE,
                    ),
                )
                logger.info(f"Created Qdrant collection: {name}")

    # ----- Chat metadata (per-org) -----
    def _metadata_collection_name(self, org_id: str, org_name: Optional[str] = None) -> str:
        return _metadata_and_wisdom_names(org_id, org_name)[0]

    def _wisdom_collection_name(self, org_id: str, org_name: Optional[str] = None) -> str:
        return _metadata_and_wisdom_names(org_id, org_name)[1]

    def get_or_create_collection(self, org_id: str, org_name: Optional[str] = None) -> str:
        """Return metadata collection name; ensure it exists."""
        name = self._metadata_collection_name(org_id, org_name)
        self._ensure_collection(name)
        return name

    def list_collection_names(self) -> List[str]:
        """List all collection names in Qdrant (for verification from API)."""
        try:
            client = self._get_client()
            result = client.get_collections()
            # qdrant-client can return result.collections or result.result.collections; handle both object and dict shapes
            collections = getattr(result, "collections", None)
            if not collections and hasattr(result, "result"):
                inner = getattr(result, "result", None)
                collections = getattr(inner, "collections", None) if inner else None
            if not collections and isinstance(getattr(result, "__dict__", None), dict):
                result_dict = getattr(result, "__dict__", {}) or {}
                inner = result_dict.get("result")
                if isinstance(inner, dict):
                    collections = inner.get("collections")
                elif inner is not None:
                    collections = getattr(inner, "collections", None)
            if collections is None and hasattr(result, "__iter__") and not isinstance(result, (str, bytes)):
                collections = list(result)
            collections = collections or []
            names = []
            for c in collections:
                n = getattr(c, "name", None)
                if n is None and isinstance(c, dict):
                    n = c.get("name")
                if n is not None:
                    names.append(str(n))
            logger.info(f"Qdrant collections listed: {names} (total {len(names)})")
            return names
        except Exception as e:
            logger.warning(f"Failed to list Qdrant collections: {e}", exc_info=True)
            return []

    def index_metadata(self, org_id: str, metadata: Dict[str, Any], org_name: Optional[str] = None) -> int:
        """Index Salesforce metadata into Qdrant (for Chat RAG). Uses only raw HTTP (no qdrant_client) to avoid sparse_vectors error."""
        collection_name = self._metadata_collection_name(org_id, org_name)
        _qdrant_ensure_collection_http(collection_name, VECTOR_SIZE, url=self._url, api_key=self._api_key)

        documents = []
        payloads = []

        for obj in metadata.get("objects", []):
            obj_name = obj.get("name", "Unknown")
            obj_text = f"Object: {obj_name}\nLabel: {obj.get('label', '')}\nFields: {len(obj.get('fields', []))}"
            if obj.get("fields"):
                field_names = [f.get("name", "") for f in obj["fields"][:20]]
                obj_text += f"\nField names: {', '.join(field_names)}"
            documents.append(obj_text)
            payloads.append({"type": "object", "name": obj_name, "text": obj_text})

        for cls in metadata.get("apexClasses", []):
            cls_name = cls.get("name", "Unknown")
            cls_text = f"Apex Class: {cls_name}\n"
            if cls.get("body"):
                cls_text += cls["body"][:2000]
            documents.append(cls_text)
            payloads.append({"type": "apex_class", "name": cls_name, "text": cls_text})

        for trigger in metadata.get("apexTriggers", []):
            trigger_name = trigger.get("name", "Unknown")
            trigger_text = f"Apex Trigger: {trigger_name}\nObject: {trigger.get('tableEnumOrId', '')}\n"
            if trigger.get("body"):
                trigger_text += trigger["body"][:2000]
            documents.append(trigger_text)
            payloads.append({"type": "trigger", "name": trigger_name, "text": trigger_text})

        for flow in metadata.get("flows", []):
            flow_name = flow.get("fullName", flow.get("name", "Unknown"))
            flow_text = f"Flow: {flow_name}\nType: {flow.get('processType', 'Unknown')}\nStatus: {flow.get('status', 'Unknown')}"
            documents.append(flow_text)
            payloads.append({"type": "flow", "name": flow_name, "text": flow_text})

        for lwc in metadata.get("lwcComponents", []):
            lwc_name = lwc.get("developerName", lwc.get("DeveloperName", "Unknown"))
            lwc_label = lwc.get("masterLabel", lwc.get("MasterLabel", ""))
            lwc_text = f"Lightning Web Component: {lwc_name}\nLabel: {lwc_label}"
            if lwc.get("description") or lwc.get("Description"):
                lwc_text += f"\nDescription: {lwc.get('description', lwc.get('Description', ''))}"
            documents.append(lwc_text)
            payloads.append({"type": "lwc", "name": lwc_name, "text": lwc_text})

        for aura in metadata.get("auraComponents", []):
            aura_name = aura.get("developerName", aura.get("DeveloperName", "Unknown"))
            aura_label = aura.get("masterLabel", aura.get("MasterLabel", ""))
            aura_text = f"Aura Component: {aura_name}\nLabel: {aura_label}"
            if aura.get("description") or aura.get("Description"):
                aura_text += f"\nDescription: {aura.get('description', aura.get('Description', ''))}"
            documents.append(aura_text)
            payloads.append({"type": "aura", "name": aura_name, "text": aura_text})

        if not documents:
            return 0

        vectors = _openai_embed_batch(documents)
        # Use raw HTTP upsert so the request body has only id, vector, payload (no sparse_vectors).
        # PointStruct / client.upsert can trigger server validation "sparse_vectors - Extra inputs are not permitted".
        ids_meta = [
            f"{org_id}_obj_{p.get('name', i)}" if p.get("type") == "object"
            else f"{org_id}_cls_{p.get('name', i)}" if p.get("type") == "apex_class"
            else f"{org_id}_trg_{p.get('name', i)}" if p.get("type") == "trigger"
            else f"{org_id}_flow_{p.get('name', i)}" if p.get("type") == "flow"
            else f"{org_id}_lwc_{p.get('name', i)}" if p.get("type") == "lwc"
            else f"{org_id}_aura_{p.get('name', i)}"
            for i, p in enumerate(payloads)
        ]
        points_body = [
            {"id": str(_to_qdrant_id(uid)), "vector": v, "payload": {**p, "org_id": org_id}}
            for uid, v, p in zip(ids_meta, vectors, payloads)
        ]
        _qdrant_put_points(collection_name, points_body, wait=True, url=self._url, api_key=self._api_key)
        logger.info(f"Indexed {len(documents)} items for org {org_id} into Qdrant collection {collection_name}")
        return len(documents)

    def search(self, org_id: str, query: str, k: int = 5, org_name: Optional[str] = None) -> List[Dict]:
        """Search metadata for an org (Chat RAG)."""
        try:
            collection_name = self._metadata_collection_name(org_id, org_name)
            self._ensure_collection(collection_name)
            qv = _openai_embed(query)
            client = self._get_client()
            query_vector = (DENSE_VECTOR_NAME, qv) if USE_HYBRID else qv
            query_val = query_vector[1] if isinstance(query_vector, tuple) else query_vector
            using_val = query_vector[0] if isinstance(query_vector, tuple) else None
            results = client.query_points(
                collection_name=collection_name,
                query=query_val,
                using=using_val,
                limit=k,
                with_payload=True,
            )
            items = []
            points = getattr(results, "points", None) or []
            for hit in points:
                payload = (getattr(hit, "payload", None) or {}) if not isinstance(hit, dict) else hit.get("payload", {})
                score = (getattr(hit, "score", None) or 0) if not isinstance(hit, dict) else hit.get("score", 0)
                items.append({
                    "text": payload.get("text", ""),
                    "metadata": {k: v for k, v in payload.items() if k not in ("text", "org_id")},
                    "distance": score,
                })
            return items
        except Exception as e:
            logger.error(f"Search error for org {org_id}: {e}")
            return []

    def delete_collection_by_name(self, collection_name: str) -> None:
        """Delete a collection by name via HTTP. No-op if 404. Used for Orbit collection management."""
        _qdrant_delete_collection_http(collection_name, url=self._url, api_key=self._api_key)

    def delete_collection(self, org_id: str, org_name: Optional[str] = None):
        """Delete org metadata and wisdom collections for an org. No-op if a collection does not exist (404). Never raises."""
        client = self._get_client()
        for name in [self._metadata_collection_name(org_id, org_name), self._wisdom_collection_name(org_id, org_name)]:
            try:
                client.delete_collection(name)
                logger.info(f"Deleted collection {name}")
            except BaseException as e:
                err_msg = str(e).lower()
                if "404" in err_msg or "not found" in err_msg or "does not exist" in err_msg or "detail" in err_msg:
                    logger.info(f"Collection {name} did not exist (skip delete)")
                else:
                    logger.warning(f"Delete collection {name}: {e}")

    # ----- Document store (global knowledge base) -----
    def upsert_documents(
        self,
        collection_name: str,
        ids: List[str],
        documents: List[str],
        metadatas: List[Dict],
        api_key: Optional[str] = None,
    ):
        self._ensure_collection(collection_name)
        vectors = _openai_embed_batch(documents, api_key=api_key)

        def _doc_id_str(uid: Union[str, uuid.UUID, int]) -> str:
            if isinstance(uid, str):
                return str(_to_qdrant_id(uid))
            return str(uid)

        points_body = []
        for uid, v, doc, meta in zip(ids, vectors, documents, metadatas):
            payload = {"text": doc, **meta}
            if USE_HYBRID:
                idx, vals = _sparse_vector_from_text(doc)
                if idx and vals:
                    vec = {
                        DENSE_VECTOR_NAME: v,
                        SPARSE_VECTOR_NAME: {"indices": idx, "values": vals},
                    }
                else:
                    vec = v
            else:
                vec = v
            points_body.append({"id": _doc_id_str(uid), "vector": vec, "payload": payload})
        _qdrant_put_points(collection_name, points_body, wait=False, url=self._url, api_key=self._api_key)

    def search_documents(
        self,
        collection_name: str,
        query: str,
        k: int = 5,
        filter_payload: Optional[Dict] = None,
    ) -> List[Dict]:
        from qdrant_client.http import models as qdrant_models

        try:
            self._ensure_collection(collection_name)
            qv = _openai_embed(query)
            client = self._get_client()
            query_filter = None
            if filter_payload and filter_payload.get("category"):
                cats = filter_payload["category"]
                if isinstance(cats, str):
                    cats = [cats]
                query_filter = qdrant_models.Filter(
                    must=[
                        qdrant_models.FieldCondition(
                            key="category",
                            match=qdrant_models.MatchAny(any=cats),
                        )
                    ]
                )
            query_vector = (DENSE_VECTOR_NAME, qv) if USE_HYBRID else qv
            query_val = query_vector[1] if isinstance(query_vector, tuple) else query_vector
            using_val = query_vector[0] if isinstance(query_vector, tuple) else None
            results = client.query_points(
                collection_name=collection_name,
                query=query_val,
                using=using_val,
                limit=k,
                query_filter=query_filter,
                with_payload=True,
            )
            items = []
            points = getattr(results, "points", None) or []
            for hit in points:
                payload = (getattr(hit, "payload", None) or {}) if not isinstance(hit, dict) else hit.get("payload", {})
                score = (getattr(hit, "score", None) or 0) if not isinstance(hit, dict) else hit.get("score", 0)
                items.append({
                    "content": payload.get("text", ""),
                    "document_name": payload.get("source", "Unknown"),
                    "category": payload.get("category", ""),
                    "section_title": payload.get("section_title", ""),
                    "distance": score,
                })
            return items
        except Exception as e:
            logger.error(f"Document search error: {e}")
            return []

    def get_document_ids_by_filter(self, collection_name: str, document_id: str) -> List[Any]:
        from qdrant_client.http import models as qdrant_models

        client = self._get_client()
        try:
            points, _ = client.scroll(
                collection_name=collection_name,
                scroll_filter=qdrant_models.Filter(
                    must=[
                        qdrant_models.FieldCondition(
                            key="document_id",
                            match=qdrant_models.MatchValue(value=document_id),
                        )
                    ]
                ),
                limit=1000,
            )
            return [p.id for p in (points or [])]
        except Exception as e:
            logger.warning(f"Scroll for document_id {document_id}: {e}")
            return []

    def delete_document_chunks(self, collection_name: str, point_ids: List[str]):
        if not point_ids:
            return
        client = self._get_client()
        client.delete(collection_name=collection_name, points_selector=point_ids)

    # ----- Wisdom AI (per-org schema for NL → object/chart) -----
    def index_wisdom(self, org_id: str, objects: List[Dict[str, Any]], org_name: Optional[str] = None) -> int:
        """
        Index synced object schema for Wisdom AI. Uses only raw HTTP (no qdrant_client) to avoid sparse_vectors error.
        objects: [{ apiName, label, recordCount, fieldNames?, relationships? }]
        """
        collection_name = self._wisdom_collection_name(org_id, org_name)
        # Delete existing collection so we recreate dense-only (old collection may have had sparse_vectors config).
        _qdrant_delete_collection_http(collection_name, url=self._url, api_key=self._api_key)
        _qdrant_ensure_collection_http(collection_name, VECTOR_SIZE, url=self._url, api_key=self._api_key)

        documents = []
        payloads = []
        for o in objects:
            api_name = o.get("apiName", o.get("name", ""))
            label = o.get("label", api_name)
            field_names = o.get("fieldNames", o.get("fields", []))
            if isinstance(field_names, list) and field_names and isinstance(field_names[0], dict):
                field_names = [f.get("name", f.get("key", "")) for f in field_names]
            elif not isinstance(field_names, list):
                field_names = list(field_names) if isinstance(field_names, (list, tuple)) else []
            rels = o.get("relationships", [])
            rel_names = [r.get("toObject", r.get("toObjectName", "")) for r in rels] if isinstance(rels, list) else []
            # Build searchable text for "contacts by account", "show me opportunities", etc.
            doc = (
                f"Object: {api_name}. Label: {label}. "
                f"Fields: {', '.join(field_names[:30])}. "
                f"Relationships: {', '.join(rel_names)}. "
                f"Use for: {label.lower()}, {api_name.lower()}, records, table, chart, bar chart, pie chart, group by, count."
            )
            documents.append(doc)
            # Suggest groupBy: often the first relationship name field (e.g. Account_Name)
            group_hint = None
            for r in (rels or [])[:5]:
                to_obj = r.get("toObject", r.get("toObjectName", ""))
                if to_obj:
                    group_hint = f"{r.get('fromField', '')}_Name" or f"{to_obj}_Name"
                    break
            payloads.append({
                "text": doc,
                "objectApiName": api_name,
                "label": label,
                "fieldNames": field_names[:20],
                "groupByHint": group_hint,
                "org_id": org_id,
            })

        if not documents:
            return 0

        vectors = _openai_embed_batch(documents)
        wisdom_id = lambda i, p: _to_qdrant_id(f"wisdom_{org_id}_{p.get('objectApiName', i)}")
        # Use raw HTTP upsert so the request body has only id, vector, payload (no sparse_vectors).
        # PointStruct / client.upsert can trigger server validation "sparse_vectors - Extra inputs are not permitted".
        points_body = [
            {"id": str(wisdom_id(i, p)), "vector": v, "payload": p}
            for i, (v, p) in enumerate(zip(vectors, payloads))
        ]
        logger.info(f"Wisdom: upserting {len(points_body)} points via raw HTTP (no qdrant_client) to {collection_name}")
        _qdrant_put_points(collection_name, points_body, wait=True, url=self._url, api_key=self._api_key)
        logger.info(f"Indexed {len(documents)} Wisdom objects for org {org_id} into {collection_name} at {settings.qdrant_url}")
        return len(documents)

    def search_wisdom(self, org_id: str, query: str, k: int = 3, org_name: Optional[str] = None) -> List[Dict]:
        """
        Semantic search over Wisdom schema. Returns best-matching objects (and hints)
        for natural language like "show me contacts by account" or "bar chart of opportunities".
        """
        try:
            collection_name = self._wisdom_collection_name(org_id, org_name)
            self._ensure_collection(collection_name)
            qv = _openai_embed(query)
            client = self._get_client()
            query_vector = (DENSE_VECTOR_NAME, qv) if USE_HYBRID else qv
            query_val = query_vector[1] if isinstance(query_vector, tuple) else query_vector
            using_val = query_vector[0] if isinstance(query_vector, tuple) else None
            results = client.query_points(
                collection_name=collection_name,
                query=query_val,
                using=using_val,
                limit=k,
                with_payload=True,
            )
            out = []
            points = getattr(results, "points", None) or []
            for hit in points:
                p = (getattr(hit, "payload", None) or {}) if not isinstance(hit, dict) else hit.get("payload", {})
                score = (getattr(hit, "score", None) or 0) if not isinstance(hit, dict) else hit.get("score", 0)
                out.append({
                    "objectApiName": p.get("objectApiName"),
                    "label": p.get("label"),
                    "groupByHint": p.get("groupByHint"),
                    "fieldNames": p.get("fieldNames", []),
                    "score": score,
                })
            return out
        except Exception as e:
            logger.error(f"Wisdom search error for org {org_id}: {e}")
            return []


def get_vector_store():
    """Return Qdrant or FAISS backend based on VECTOR_STORE_BACKEND env (qdrant | faiss)."""
    backend = getattr(settings, "vector_store_backend", "qdrant") or "qdrant"
    if backend.strip().lower() == "faiss":
        from app.services.vectorstore_faiss import FaissVectorStore
        return FaissVectorStore()
    return VectorStoreManager()


def get_store_for_request(vector_config=None):
    """Return vector store for this request. If vector_config is provided (from Connect Vector), use it; else use global."""
    if vector_config is None or not getattr(vector_config, "provider", None):
        return vector_store
    provider = (vector_config.provider or "").strip().lower()
    if provider == "qdrant":
        url = getattr(vector_config, "url", None) or settings.qdrant_url
        api_key = getattr(vector_config, "api_key", None) or ""
        return VectorStoreManager(url=url, api_key=api_key or None)
    if provider == "pinecone":
        api_key = getattr(vector_config, "api_key", None) or ""
        url = getattr(vector_config, "url", None) or ""
        if not api_key:
            return vector_store
        from app.services.vectorstore_pinecone import PineconeVectorStore
        embedding_model = getattr(vector_config, "embedding_model", None) or None
        vector_size = getattr(vector_config, "vector_size", None)
        return PineconeVectorStore(
            api_key=api_key,
            host=url.strip() or None,
            embedding_model=embedding_model,
            vector_size=vector_size,
        )
    return vector_store


def _orbit_build_filter(filter_payload: Optional[Dict] = None):
    """
    Build Qdrant Filter from optional filter_payload.
    Supports: {"source_ids": ["id1", "id2"]} -> must source_id match any of these (ACL allowlist).
    """
    if not filter_payload:
        return None
    from qdrant_client.http import models as qdrant_models

    must = []
    source_ids = filter_payload.get("source_ids")
    if isinstance(source_ids, list) and source_ids:
        must.append(
            qdrant_models.FieldCondition(
                key="source_id",
                match=qdrant_models.MatchAny(any=[str(s) for s in source_ids]),
            )
        )
    if not must:
        return None
    return qdrant_models.Filter(must=must)


def orbit_search_points(
    collection_name: str,
    query: str,
    limit: int,
    client=None,
    url: Optional[str] = None,
    api_key: Optional[str] = None,
    filter_payload: Optional[Dict] = None,
    llm_api_key: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """
    Search an Orbit collection. Uses Qdrant REST API only (no Python client) to avoid
    client API differences. Returns list of {content, source_name, source_id, source_type, score}.
    filter_payload: optional {"source_ids": ["id1","id2"]} to restrict results (ACL).
    llm_api_key: optional OpenAI key override (from user's LLM connector).
    """
    qv = _openai_embed_batch([query], api_key=llm_api_key)[0] if query else []
    base_url = (url or getattr(settings, "qdrant_url", None) or "").strip()
    if not base_url:
        raise RuntimeError("QDRANT_URL is not set; cannot search Orbit collection")
    return _qdrant_search_points_http(
        collection_name=collection_name,
        vector=qv,
        limit=limit,
        url=base_url,
        api_key=api_key if api_key is not None else getattr(settings, "qdrant_api_key", None),
        filter_payload=filter_payload,
    )


def knowledge_search_multi(
    collection_names: List[str],
    query: str,
    limit: int = 10,
    filter_payload: Optional[Dict] = None,
    url: Optional[str] = None,
    api_key: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """
    Search multiple collections (e.g. shared + app-specific), merge by score, return top results.
    Phase 3.3 cross-app knowledge search. Skips collections that do not exist (404).
    """
    if not collection_names or not query or not query.strip():
        return []
    qv = _openai_embed(query)
    base_url = (url or getattr(settings, "qdrant_url", None) or "").strip()
    if not base_url:
        logger.warning("knowledge_search_multi: QDRANT_URL not set")
        return []
    api_key = api_key if api_key is not None else getattr(settings, "qdrant_api_key", None)
    merged: List[Dict[str, Any]] = []
    per_collection = max(limit, 20)
    for cname in collection_names:
        if not cname or not cname.strip():
            continue
        try:
            hits = _qdrant_search_points_http(
                collection_name=cname.strip(),
                vector=qv,
                limit=per_collection,
                url=base_url,
                api_key=api_key,
                filter_payload=filter_payload,
            )
            for h in hits:
                h["_collection"] = cname
                merged.append(h)
        except Exception as e:
            err = str(e).lower()
            if "404" in err or "not found" in err or "does not exist" in err:
                logger.debug("knowledge_search_multi: collection %s not found, skip", cname)
            else:
                logger.warning("knowledge_search_multi: search %s failed: %s", cname, e)
    merged.sort(key=lambda x: float(x.get("score", 0)), reverse=True)
    return merged[:limit]


def _apply_rrf(results: List[Dict[str, Any]], k: int = 60) -> List[Dict[str, Any]]:
    """
    Apply Reciprocal Rank Fusion scoring to a single collection's results.
    RRF formula: score(d) = 1 / (k + rank) where rank starts at 1.
    """
    rrf_results = []
    for rank, result in enumerate(results, start=1):
        rrf_result = result.copy()
        rrf_result["rrf_score"] = 1.0 / (k + rank)
        rrf_results.append(rrf_result)
    return rrf_results


def _merge_results_rrf(
    collection_results: Dict[str, List[Dict[str, Any]]],
    k: int = 60,
    limit: int = 10,
) -> List[Dict[str, Any]]:
    """
    Merge results from multiple collections using Reciprocal Rank Fusion.
    Documents appearing in multiple collections get scores summed.
    """
    doc_scores: Dict[str, Dict[str, Any]] = {}
    
    for collection_name, results in collection_results.items():
        for rank, result in enumerate(results, start=1):
            doc_id = result.get("source_id") or result.get("id", f"doc_{rank}_{collection_name}")
            rrf_score = 1.0 / (k + rank)
            
            if doc_id in doc_scores:
                doc_scores[doc_id]["rrf_score"] += rrf_score
                doc_scores[doc_id]["collections"].append(collection_name)
                if result.get("score", 0) > doc_scores[doc_id]["best_score"]:
                    doc_scores[doc_id]["best_score"] = result.get("score", 0)
                    doc_scores[doc_id]["data"] = result
            else:
                doc_scores[doc_id] = {
                    "rrf_score": rrf_score,
                    "best_score": result.get("score", 0),
                    "collections": [collection_name],
                    "data": result,
                }
    
    sorted_results = sorted(doc_scores.values(), key=lambda x: x["rrf_score"], reverse=True)
    
    merged = []
    for item in sorted_results[:limit]:
        result = item["data"].copy()
        result["fusion_score"] = item["rrf_score"]
        result["rrf_score"] = item["rrf_score"]
        result["original_score"] = item["best_score"]
        result["found_in_collections"] = item["collections"]
        merged.append(result)
    
    return merged


def federated_search(
    collections: List[str],
    query: str,
    limit: int = 10,
    filter_payload: Optional[Dict] = None,
    url: Optional[str] = None,
    api_key: Optional[str] = None,
    use_rrf: bool = True,
    rrf_k: int = 60,
) -> Dict[str, Any]:
    """
    Federated search across multiple collections with Reciprocal Rank Fusion (RRF).
    
    RRF formula: score(d) = Σ 1/(k + rank_i(d)) for each collection where doc appears
    This gives higher scores to documents that rank well across multiple collections.
    
    Returns:
        {
            "results": [...],
            "collection_stats": {collection_name: {"searched": bool, "hits": int, "error": str?}},
            "total_searched": int,
            "fusion_method": "rrf" | "score"
        }
    """
    if not collections or not query or not query.strip():
        return {"results": [], "collection_stats": {}, "total_searched": 0, "fusion_method": "none"}

    qv = _openai_embed(query)
    base_url = (url or getattr(settings, "qdrant_url", None) or "").strip()
    if not base_url:
        logger.warning("federated_search: QDRANT_URL not set")
        return {"results": [], "collection_stats": {}, "total_searched": 0, "fusion_method": "none"}
    
    api_key = api_key if api_key is not None else getattr(settings, "qdrant_api_key", None)
    
    collection_stats: Dict[str, Dict[str, Any]] = {}
    per_collection_results: Dict[str, List[Dict[str, Any]]] = {}
    per_collection = max(limit * 2, 30)

    for cname in collections:
        cname = (cname or "").strip()
        if not cname:
            continue
        try:
            hits = _qdrant_search_points_http(
                collection_name=cname,
                vector=qv,
                limit=per_collection,
                url=base_url,
                api_key=api_key,
                filter_payload=filter_payload,
            )
            for h in hits:
                h["_collection"] = cname
            per_collection_results[cname] = hits
            collection_stats[cname] = {"searched": True, "hits": len(hits)}
        except Exception as e:
            err = str(e).lower()
            if "404" in err or "not found" in err or "does not exist" in err:
                collection_stats[cname] = {"searched": False, "hits": 0, "error": "Collection not found"}
                logger.debug("federated_search: collection %s not found, skip", cname)
            else:
                collection_stats[cname] = {"searched": False, "hits": 0, "error": str(e)[:100]}
                logger.warning("federated_search: search %s failed: %s", cname, e)

    if use_rrf:
        doc_scores: Dict[str, Dict[str, Any]] = {}
        
        for cname, hits in per_collection_results.items():
            for rank, hit in enumerate(hits, start=1):
                doc_id = hit.get("source_id") or hit.get("id", f"doc_{rank}_{cname}")
                rrf_score = 1.0 / (rrf_k + rank)
                
                if doc_id in doc_scores:
                    doc_scores[doc_id]["rrf_score"] += rrf_score
                    doc_scores[doc_id]["collections"].append(cname)
                    if hit.get("score", 0) > doc_scores[doc_id]["best_score"]:
                        doc_scores[doc_id]["best_score"] = hit.get("score", 0)
                        doc_scores[doc_id]["data"] = hit
                else:
                    doc_scores[doc_id] = {
                        "rrf_score": rrf_score,
                        "best_score": hit.get("score", 0),
                        "collections": [cname],
                        "data": hit,
                    }
        
        sorted_results = sorted(doc_scores.values(), key=lambda x: x["rrf_score"], reverse=True)
        
        results = []
        for item in sorted_results[:limit]:
            result = item["data"].copy()
            result["fusion_score"] = item["rrf_score"]
            result["original_score"] = item["best_score"]
            result["found_in_collections"] = item["collections"]
            results.append(result)
        
        return {
            "results": results,
            "collection_stats": collection_stats,
            "total_searched": sum(1 for s in collection_stats.values() if s.get("searched")),
            "fusion_method": "rrf",
        }
    else:
        merged: List[Dict[str, Any]] = []
        for cname, hits in per_collection_results.items():
            merged.extend(hits)
        merged.sort(key=lambda x: float(x.get("score", 0)), reverse=True)
        
        seen_ids: set = set()
        deduplicated = []
        for hit in merged:
            doc_id = hit.get("source_id") or hit.get("id")
            if doc_id and doc_id not in seen_ids:
                seen_ids.add(doc_id)
                deduplicated.append(hit)
        
        return {
            "results": deduplicated[:limit],
            "collection_stats": collection_stats,
            "total_searched": sum(1 for s in collection_stats.values() if s.get("searched")),
            "fusion_method": "score",
        }


def orbit_export_chunks(
    collection_name: str,
    limit: int = 10000,
    client=None,
    filter_payload: Optional[Dict] = None,
) -> List[Dict[str, Any]]:
    """Scroll an Orbit collection and return chunks for export. filter_payload e.g. {"source_ids": ["id1"]}."""
    if client is None:
        client = get_vector_store()._get_client()

    chunks: List[Dict[str, Any]] = []
    offset = None
    query_filter = _orbit_build_filter(filter_payload)

    try:
        while len(chunks) < limit:
            batch: Any
            points_batch, offset = client.scroll(
                collection_name=collection_name,
                limit=min(500, limit - len(chunks)),
                offset=offset,
                with_payload=True,
                scroll_filter=query_filter,
            )
            if not points_batch:
                break
            for point in points_batch:
                payload = getattr(point, "payload", None) or {}
                text = payload.get("text", "")
                if text:
                    chunks.append({
                        "id": str(getattr(point, "id", "")),
                        "text": text,
                        "source": payload.get("source", ""),
                        "source_id": payload.get("source_id", ""),
                        "source_type": payload.get("source_type", "text"),
                    })
            if offset is None:
                break
    except Exception as e:
        logger.warning(f"orbit_export_chunks error: {e}")
    return chunks[:limit]


def orbit_delete_points_by_source_id(
    collection_name: str,
    source_id: str,
    client=None,
) -> int:
    """Delete all points in an Orbit collection whose payload.source_id equals source_id. Returns count deleted."""
    if client is None:
        client = get_vector_store()._get_client()

    from qdrant_client.http import models as qdrant_models

    query_filter = _orbit_build_filter({"source_ids": [source_id]})
    if not query_filter:
        return 0

    deleted = 0
    offset = None
    batch_size = 500
    try:
        while True:
            points_batch, offset = client.scroll(
                collection_name=collection_name,
                limit=batch_size,
                offset=offset,
                with_payload=False,
                scroll_filter=query_filter,
            )
            if not points_batch:
                break
            point_ids = [getattr(p, "id", None) for p in points_batch if getattr(p, "id", None) is not None]
            if point_ids:
                client.delete(collection_name=collection_name, points_selector=point_ids)
                deleted += len(point_ids)
            if offset is None:
                break
    except Exception as e:
        logger.warning(f"orbit_delete_points_by_source_id error: {e}")
        raise
    return deleted


vector_store = get_vector_store()
