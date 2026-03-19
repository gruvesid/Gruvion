"""
Pinecone vector store. Same interface as VectorStoreManager for metadata, wisdom, and list_collection_names.
Uses one index (sf2d365) with namespaces = collection names (metadata_*, wisdom_*).
"""
import logging
import re
from typing import List, Dict, Any, Optional, Tuple

from openai import OpenAI

from app.config import settings

logger = logging.getLogger(__name__)

VECTOR_SIZE = getattr(settings, "vector_size", 1536)
INDEX_NAME = "sf2d365"
_PINECONE_UPSERT_BATCH = 100  # Pinecone serverless max vectors per upsert request


def _slug_from_org_name(org_name: str) -> str:
    if not org_name or not org_name.strip():
        return ""
    slug = re.sub(r"[^a-z0-9]+", "_", org_name.lower().strip())
    return slug.strip("_")[:64]


def _short_org_id(org_id: str) -> str:
    return (org_id or "").replace("-", "")[:8]


def _safe_collection_name(org_id: str) -> str:
    return (org_id or "").replace("-", "_").replace(" ", "_")[:128]


# Pinecone metadata: max string length and list size to avoid 400 (server limits).
_PINECONE_META_STR_MAX = 1000
_PINECONE_META_LIST_MAX = 100


def _pinecone_metadata(metadata: Dict[str, Any]) -> Dict[str, Any]:
    """Pinecone only allows string, number, boolean, or string[]. No nulls, no nested objects. Truncate long values."""
    out = {}
    for k, v in (metadata or {}).items():
        if v is None:
            continue
        if isinstance(v, bool):
            out[k] = v
        elif isinstance(v, (int, float)):
            out[k] = v
        elif isinstance(v, str):
            if not v:  # skip empty strings – Pinecone SDK may serialise them as null
                continue
            out[k] = v[:_PINECONE_META_STR_MAX] if len(v) > _PINECONE_META_STR_MAX else v
        elif isinstance(v, (list, tuple)):
            arr = [str(x) for x in v[:_PINECONE_META_LIST_MAX] if x is not None and str(x)]
            if not arr:
                continue
            out[k] = arr
        else:
            out[k] = str(v)[:_PINECONE_META_STR_MAX]
    return out


def _metadata_and_wisdom_names(org_id: str, org_name: Optional[str] = None) -> Tuple[str, str]:
    if org_name and _slug_from_org_name(org_name):
        slug = _slug_from_org_name(org_name)
        short_id = _short_org_id(org_id)
        return f"metadata_{slug}_{short_id}", f"wisdom_{slug}_{short_id}"
    safe = _safe_collection_name(org_id)
    return f"org_{safe}", f"wisdom_{safe}"


def _openai_embed(text: str) -> List[float]:
    client = OpenAI(api_key=settings.openai_api_key)
    r = client.embeddings.create(model=settings.openai_embedding_model, input=text)
    return r.data[0].embedding


def _openai_embed_batch(
    texts: List[str],
    model: Optional[str] = None,
    vector_size: Optional[int] = None,
) -> List[List[float]]:
    if not texts:
        return []
    embed_model = (model or getattr(settings, "openai_embedding_model", None) or "text-embedding-3-small").strip()
    dim = vector_size if vector_size is not None and vector_size > 0 else VECTOR_SIZE
    client = OpenAI(api_key=settings.openai_api_key)
    # Pass dimensions to OpenAI when vector_size is set (text-embedding-3-* supports this).
    kwargs: Dict[str, Any] = {"model": embed_model, "input": texts}
    if vector_size is not None and vector_size > 0 and "text-embedding-3" in embed_model:
        kwargs["dimensions"] = vector_size
    r = client.embeddings.create(**kwargs)
    by_index = {e.index: e.embedding for e in r.data}
    return [by_index.get(i, [0.0] * dim) for i in range(len(texts))]


def _batched_upsert(index, vectors_payload: list, namespace: str):
    """Upsert vectors in batches to avoid Pinecone serverless limits. Logs details on 400 errors."""
    for start in range(0, len(vectors_payload), _PINECONE_UPSERT_BATCH):
        batch = vectors_payload[start : start + _PINECONE_UPSERT_BATCH]
        # DEBUG: log every metadata dict so we can spot the offending value
        for item in batch:
            meta = item.get("metadata") or {}
            for mk, mv in meta.items():
                if mv is None or (isinstance(mv, str) and not mv):
                    logger.warning("BAD_META id=%s key=%s value=%r type=%s", item.get("id"), mk, mv, type(mv).__name__)
            logger.info("UPSERT_META id=%s keys=%s", item.get("id"), {k: type(v).__name__ for k, v in meta.items()})
        try:
            index.upsert(vectors=batch, namespace=namespace)
        except Exception as e:
            err_str = str(e)
            sample = batch[0] if batch else {}
            dim = len(sample.get("values", [])) if sample else 0
            meta = sample.get("metadata") or {}
            logger.error(
                "Pinecone upsert FAILED (batch %d-%d, namespace=%s): %s | "
                "sample_id=%s, vector_dim=%d, meta=%r",
                start, start + len(batch), namespace, err_str,
                sample.get("id", "?"), dim, meta,
            )
            raise


class PineconeVectorStore:
    """Pinecone-backed vector store. One index, namespaces = collection names. When host is set, connect directly to that index host."""

    def __init__(
        self,
        api_key: str,
        host: Optional[str] = None,
        embedding_model: Optional[str] = None,
        vector_size: Optional[int] = None,
    ):
        self._api_key = api_key
        self._host = (host or "").strip() or None
        self._index = None
        self._embedding_model = embedding_model or None
        self._vector_size = vector_size if vector_size is not None and vector_size > 0 else None

    def _get_index(self):
        if self._index is None:
            try:
                from pinecone import Pinecone
            except ImportError as e:
                raise RuntimeError("pinecone not installed. pip install pinecone") from e
            pc = Pinecone(api_key=self._api_key)
            if self._host:
                # Connect directly to the index host (from Connect Vector). Strip scheme; client expects hostname only.
                host = (self._host or "").strip()
                if host.startswith("https://"):
                    host = host[8:]
                elif host.startswith("http://"):
                    host = host[7:]
                host = host.rstrip("/").split("/")[0]
                self._index = pc.Index(host=host)
                logger.info(f"Pinecone connected to host: {host}")
            else:
                # Create index if not exists (when no host URL provided)
                existing = [n.name for n in pc.list_indexes()]
                if INDEX_NAME not in existing:
                    pc.create_index(
                        name=INDEX_NAME,
                        dimension=VECTOR_SIZE,
                        metric="cosine",
                    )
                    logger.info(f"Created Pinecone index: {INDEX_NAME}")
                self._index = pc.Index(INDEX_NAME)
        return self._index

    def _metadata_collection_name(self, org_id: str, org_name: Optional[str] = None) -> str:
        return _metadata_and_wisdom_names(org_id, org_name)[0]

    def _wisdom_collection_name(self, org_id: str, org_name: Optional[str] = None) -> str:
        return _metadata_and_wisdom_names(org_id, org_name)[1]

    def get_or_create_collection(self, org_id: str, org_name: Optional[str] = None) -> str:
        name = self._metadata_collection_name(org_id, org_name)
        self._get_index()
        return name

    def list_collection_names(self) -> List[str]:
        try:
            index = self._get_index()
            stats = index.describe_index_stats()
            namespaces = list(stats.namespaces.keys()) if stats.namespaces else []
            return namespaces
        except Exception as e:
            logger.warning(f"Pinecone list namespaces: {e}", exc_info=True)
            return []

    def index_metadata(self, org_id: str, metadata: Dict[str, Any], org_name: Optional[str] = None) -> int:
        collection_name = self._metadata_collection_name(org_id, org_name)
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
            cls_text = f"Apex Class: {cls_name}\n" + (cls.get("body", "") or "")[:2000]
            documents.append(cls_text)
            payloads.append({"type": "apex_class", "name": cls_name, "text": cls_text})

        for trigger in metadata.get("apexTriggers", []):
            trigger_name = trigger.get("name", "Unknown")
            trigger_text = f"Apex Trigger: {trigger_name}\n" + (trigger.get("body", "") or "")[:2000]
            documents.append(trigger_text)
            payloads.append({"type": "trigger", "name": trigger_name, "text": trigger_text})

        for flow in metadata.get("flows", []):
            flow_name = flow.get("fullName", flow.get("name", "Unknown"))
            flow_text = f"Flow: {flow_name}\nType: {flow.get('processType', 'Unknown')}"
            documents.append(flow_text)
            payloads.append({"type": "flow", "name": flow_name, "text": flow_text})

        for lwc in metadata.get("lwcComponents", []):
            lwc_name = lwc.get("developerName", lwc.get("DeveloperName", "Unknown"))
            lwc_text = f"LWC: {lwc_name}\n" + (lwc.get("masterLabel", lwc.get("MasterLabel", "")) or "")
            documents.append(lwc_text)
            payloads.append({"type": "lwc", "name": lwc_name, "text": lwc_text})

        for aura in metadata.get("auraComponents", []):
            aura_name = aura.get("developerName", aura.get("DeveloperName", "Unknown"))
            aura_text = f"Aura: {aura_name}"
            documents.append(aura_text)
            payloads.append({"type": "aura", "name": aura_name, "text": aura_text})

        if not documents:
            return 0

        vectors = _openai_embed_batch(
            documents,
            model=self._embedding_model,
            vector_size=self._vector_size,
        )
        ids_meta = [
            f"{org_id}_obj_{p.get('name', i)}" if p.get("type") == "object"
            else f"{org_id}_cls_{p.get('name', i)}" if p.get("type") == "apex_class"
            else f"{org_id}_trg_{p.get('name', i)}" if p.get("type") == "trigger"
            else f"{org_id}_flow_{p.get('name', i)}" if p.get("type") == "flow"
            else f"{org_id}_lwc_{p.get('name', i)}" if p.get("type") == "lwc"
            else f"{org_id}_aura_{p.get('name', i)}"
            for i, p in enumerate(payloads)
        ]
        index = self._get_index()
        vectors_payload = [
            {"id": uid, "values": v, "metadata": _pinecone_metadata({**p, "org_id": org_id})}
            for uid, v, p in zip(ids_meta, vectors, payloads)
        ]
        _batched_upsert(index, vectors_payload, collection_name)
        logger.info(f"Indexed {len(documents)} items for org {org_id} into Pinecone namespace {collection_name}")
        return len(documents)

    def search(self, org_id: str, query: str, k: int = 5, org_name: Optional[str] = None) -> List[Dict]:
        try:
            collection_name = self._metadata_collection_name(org_id, org_name)
            qv = _openai_embed(query)
            index = self._get_index()
            res = index.query(vector=qv, top_k=k, namespace=collection_name, include_metadata=True)
            items = []
            for match in (res.matches or []):
                meta = (match.metadata or {}) or {}
                items.append({
                    "text": meta.get("text", ""),
                    "metadata": {k: v for k, v in meta.items() if k not in ("text", "org_id")},
                    "distance": match.score if match.score is not None else 0,
                })
            return items
        except Exception as e:
            logger.error(f"Pinecone search error for org {org_id}: {e}")
            return []

    def delete_collection(self, org_id: str, org_name: Optional[str] = None):
        """Delete metadata and wisdom namespaces. Uses delete_namespace (serverless); falls back to delete(delete_all=True) for pod-based."""
        index = self._get_index()
        for name in [self._metadata_collection_name(org_id, org_name), self._wisdom_collection_name(org_id, org_name)]:
            try:
                if hasattr(index, "delete_namespace"):
                    index.delete_namespace(namespace=name)
                    logger.info(f"Deleted Pinecone namespace: {name}")
                else:
                    index.delete(delete_all=True, namespace=name)
                    logger.info(f"Deleted Pinecone namespace: {name}")
            except Exception as e:
                logger.warning(f"Pinecone delete namespace {name}: {e}")

    def upsert_documents(
        self,
        collection_name: str,
        ids: List[str],
        documents: List[str],
        metadatas: List[Dict],
    ):
        vectors = _openai_embed_batch(
            documents,
            model=self._embedding_model,
            vector_size=self._vector_size,
        )
        index = self._get_index()
        vectors_payload = [
            {"id": uid, "values": v, "metadata": _pinecone_metadata({"text": doc, **meta})}
            for uid, v, doc, meta in zip(ids, vectors, documents, metadatas)
        ]
        _batched_upsert(index, vectors_payload, collection_name)

    def search_documents(
        self,
        collection_name: str,
        query: str,
        k: int = 5,
        filter_payload: Optional[Dict] = None,
    ) -> List[Dict]:
        try:
            qv = _openai_embed(query)
            index = self._get_index()
            res = index.query(vector=qv, top_k=k, namespace=collection_name, include_metadata=True)
            items = []
            for match in (res.matches or []):
                meta = (match.metadata or {}) or {}
                items.append({
                    "content": meta.get("text", ""),
                    "document_name": meta.get("source", "Unknown"),
                    "category": meta.get("category", ""),
                    "section_title": meta.get("section_title", ""),
                    "distance": match.score or 0,
                })
            return items
        except Exception as e:
            logger.error(f"Pinecone document search: {e}")
            return []

    def get_document_ids_by_filter(self, collection_name: str, document_id: str) -> List[Any]:
        return []

    def delete_document_chunks(self, collection_name: str, point_ids: List[str]):
        if not point_ids:
            return
        index = self._get_index()
        index.delete(ids=point_ids, namespace=collection_name)

    def index_wisdom(self, org_id: str, objects: List[Dict[str, Any]], org_name: Optional[str] = None) -> int:
        from app.services.vectorstore import _openai_embed_batch
        collection_name = self._wisdom_collection_name(org_id, org_name)
        documents = []
        payloads = []
        for o in objects:
            api_name = o.get("apiName", o.get("name", ""))
            label = o.get("label", api_name)
            field_names = o.get("fieldNames", o.get("fields", []))
            if isinstance(field_names, list) and field_names and isinstance(field_names[0], dict):
                field_names = [f.get("name", f.get("key", "")) for f in field_names]
            else:
                field_names = list(field_names) if isinstance(field_names, (list, tuple)) else []
            rels = o.get("relationships", [])
            rel_names = [r.get("toObject", r.get("toObjectName", "")) for r in rels] if isinstance(rels, list) else []
            doc = (
                f"Object: {api_name}. Label: {label}. "
                f"Fields: {', '.join(field_names[:30])}. "
                f"Relationships: {', '.join(rel_names)}. "
                f"Use for: {label.lower()}, {api_name.lower()}, records, table, chart, bar chart, pie chart, group by, count."
            )
            documents.append(doc)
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
                "groupByHint": group_hint or "",
                "org_id": org_id,
            })

        if not documents:
            return 0

        vectors = _openai_embed_batch(
            documents,
            model=self._embedding_model,
            vector_size=self._vector_size,
        )
        index = self._get_index()
        vectors_payload = [
            {"id": f"wisdom_{org_id}_{p.get('objectApiName', i)}", "values": v, "metadata": _pinecone_metadata(p)}
            for i, (v, p) in enumerate(zip(vectors, payloads))
        ]
        _batched_upsert(index, vectors_payload, collection_name)
        logger.info(f"Indexed {len(documents)} Wisdom objects for org {org_id} into Pinecone namespace {collection_name}")
        return len(documents)

    def search_wisdom(self, org_id: str, query: str, k: int = 3, org_name: Optional[str] = None) -> List[Dict]:
        try:
            collection_name = self._wisdom_collection_name(org_id, org_name)
            qv = _openai_embed(query)
            index = self._get_index()
            res = index.query(vector=qv, top_k=k, namespace=collection_name, include_metadata=True)
            out = []
            for match in (res.matches or []):
                p = (match.metadata or {}) or {}
                out.append({
                    "objectApiName": p.get("objectApiName"),
                    "label": p.get("label"),
                    "groupByHint": p.get("groupByHint"),
                    "fieldNames": p.get("fieldNames", []),
                    "score": match.score or 0,
                })
            return out
        except Exception as e:
            logger.error(f"Pinecone Wisdom search for org {org_id}: {e}")
            return []
