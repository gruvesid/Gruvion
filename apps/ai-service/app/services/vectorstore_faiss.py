"""
FAISS-based vector store (optional backend). No server required; uses local files.
Set VECTOR_STORE_BACKEND=faiss in .env. Use when you don't want to run Qdrant (e.g. local dev).
"""
import json
import logging
import re
from pathlib import Path
from typing import List, Dict, Any, Optional, Tuple

import numpy as np

from app.config import settings
from app.services.vectorstore import (
    VECTOR_SIZE,
    _slug_from_org_name,
    _short_org_id,
    _safe_collection_name,
    _metadata_and_wisdom_names,
    _openai_embed,
    _openai_embed_batch,
)

logger = logging.getLogger(__name__)


def _faiss_index_dir() -> Path:
    path = getattr(settings, "faiss_index_path", None) or ""
    if path:
        return Path(path).resolve()
    return Path(__file__).resolve().parent.parent.parent / "faiss_indexes"


def _safe_filename(name: str) -> str:
    return re.sub(r"[^\w\-.]", "_", name)[:120]


def _normalize(v: np.ndarray) -> np.ndarray:
    n = np.linalg.norm(v)
    if n <= 0:
        return v
    return (v / n).astype(np.float32)


class FaissVectorStore:
    """FAISS-backed vector store. One index + one payload JSON per collection (file-based)."""

    def __init__(self):
        self._dir = _faiss_index_dir()
        self._dir.mkdir(parents=True, exist_ok=True)

    def _metadata_collection_name(self, org_id: str, org_name: Optional[str] = None) -> str:
        return _metadata_and_wisdom_names(org_id, org_name)[0]

    def _wisdom_collection_name(self, org_id: str, org_name: Optional[str] = None) -> str:
        return _metadata_and_wisdom_names(org_id, org_name)[1]

    def _index_path(self, collection_name: str) -> Path:
        return self._dir / f"{_safe_filename(collection_name)}.faiss"

    def _payload_path(self, collection_name: str) -> Path:
        return self._dir / f"{_safe_filename(collection_name)}.payload.json"

    def _ensure_collection(self, name: str, vector_size: int = VECTOR_SIZE):
        p = self._index_path(name)
        if p.exists():
            return
        try:
            import faiss
            index = faiss.IndexFlatIP(vector_size)
            faiss.write_index(index, str(p))
            self._save_payloads(name, [])
        except Exception as e:
            logger.warning(f"FAISS ensure_collection {name}: {e}")

    def _load_index(self, collection_name: str):
        import faiss
        p = self._index_path(collection_name)
        if not p.exists():
            return None, []
        index = faiss.read_index(str(p))
        payloads = self._load_payloads(collection_name)
        return index, payloads

    def _load_payloads(self, collection_name: str) -> List[Dict]:
        path = self._payload_path(collection_name)
        if not path.exists():
            return []
        try:
            with open(path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return []

    def _save_payloads(self, collection_name: str, payloads: List[Dict]):
        path = self._payload_path(collection_name)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(payloads, f, ensure_ascii=False)

    def get_or_create_collection(self, org_id: str, org_name: Optional[str] = None) -> str:
        name = self._metadata_collection_name(org_id, org_name)
        self._ensure_collection(name)
        return name

    def list_collection_names(self) -> List[str]:
        names = []
        for f in self._dir.glob("*.faiss"):
            # stem = name without .faiss; we use safe_filename so we can't reverse. Store mapping or use same name.
            stem = f.stem
            names.append(stem)
        return names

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
        ids_meta = [
            f"{org_id}_obj_{p.get('name', i)}" if p.get("type") == "object"
            else f"{org_id}_cls_{p.get('name', i)}" if p.get("type") == "apex_class"
            else f"{org_id}_trg_{p.get('name', i)}" if p.get("type") == "trigger"
            else f"{org_id}_flow_{p.get('name', i)}" if p.get("type") == "flow"
            else f"{org_id}_lwc_{p.get('name', i)}" if p.get("type") == "lwc"
            else f"{org_id}_aura_{p.get('name', i)}"
            for i, p in enumerate(payloads)
        ]
        full_payloads = [{**p, "org_id": org_id} for p in payloads]

        import faiss
        vecs = np.array(vectors, dtype=np.float32)
        vecs = _normalize(vecs)
        index = faiss.IndexFlatIP(len(vecs[0]))
        index.add(vecs)
        self._index_path(collection_name).parent.mkdir(parents=True, exist_ok=True)
        faiss.write_index(index, str(self._index_path(collection_name)))
        self._save_payloads(collection_name, [{"id": i, "payload": fp} for i, fp in enumerate(full_payloads)])
        logger.info(f"Indexed {len(documents)} items for org {org_id} into FAISS collection {collection_name}")
        return len(documents)

    def search(self, org_id: str, query: str, k: int = 5, org_name: Optional[str] = None) -> List[Dict]:
        try:
            collection_name = self._metadata_collection_name(org_id, org_name)
            index, payloads = self._load_index(collection_name)
            if index is None or not payloads:
                return []
            qv = _normalize(np.array([_openai_embed(query)], dtype=np.float32))
            scores, indices = index.search(qv, min(k, len(payloads)))
            items = []
            for idx, score in zip(indices[0], scores[0]):
                if idx < 0:
                    continue
                p = payloads[idx].get("payload", {}) if idx < len(payloads) else {}
                items.append({
                    "text": p.get("text", ""),
                    "metadata": {k: v for k, v in p.items() if k not in ("text", "org_id")},
                    "distance": float(score) if score is not None else 0,
                })
            return items
        except Exception as e:
            logger.error(f"FAISS search error for org {org_id}: {e}")
            return []

    def delete_collection(self, org_id: str, org_name: Optional[str] = None):
        for name in [self._metadata_collection_name(org_id, org_name), self._wisdom_collection_name(org_id, org_name)]:
            for path in [self._index_path(name), self._payload_path(name)]:
                if path.exists():
                    try:
                        path.unlink()
                        logger.info(f"Deleted FAISS collection file {path.name}")
                    except Exception as e:
                        logger.warning(f"Delete {path}: {e}")

    def upsert_documents(
        self,
        collection_name: str,
        ids: List[str],
        documents: List[str],
        metadatas: List[Dict],
    ):
        self._ensure_collection(collection_name)
        vectors = _openai_embed_batch(documents)
        vecs = _normalize(np.array(vectors, dtype=np.float32))
        import faiss
        index = faiss.IndexFlatIP(vecs.shape[1])
        index.add(vecs)
        faiss.write_index(index, str(self._index_path(collection_name)))
        payloads = [{"id": i, "payload": {"text": doc, **meta}} for i, (doc, meta) in enumerate(zip(documents, metadatas))]
        self._save_payloads(collection_name, payloads)

    def search_documents(
        self,
        collection_name: str,
        query: str,
        k: int = 5,
        filter_payload: Optional[Dict] = None,
    ) -> List[Dict]:
        try:
            index, payloads = self._load_index(collection_name)
            if index is None or not payloads:
                return []
            qv = _normalize(np.array([_openai_embed(query)], dtype=np.float32))
            scores, indices = index.search(qv, min(k, len(payloads)))
            items = []
            for idx, score in zip(indices[0], scores[0]):
                if idx < 0 or idx >= len(payloads):
                    continue
                p = payloads[idx].get("payload", {})
                if filter_payload and filter_payload.get("category"):
                    cat = p.get("category")
                    if cat not in (filter_payload["category"] if isinstance(filter_payload["category"], list) else [filter_payload["category"]]):
                        continue
                items.append({
                    "content": p.get("text", ""),
                    "document_name": p.get("source", "Unknown"),
                    "category": p.get("category", ""),
                    "section_title": p.get("section_title", ""),
                    "distance": float(score),
                })
            return items
        except Exception as e:
            logger.error(f"FAISS document search error: {e}")
            return []

    def get_document_ids_by_filter(self, collection_name: str, document_id: str) -> List[Any]:
        payloads = self._load_payloads(collection_name)
        out = []
        for i, item in enumerate(payloads):
            p = item.get("payload", {})
            if p.get("document_id") == document_id:
                out.append(str(i))
        return out

    def delete_document_chunks(self, collection_name: str, point_ids: List[str]):
        if not point_ids:
            return
        index, payloads = self._load_index(collection_name)
        if index is None or not payloads:
            return
        ids_set = set(point_ids)
        new_payloads = [p for i, p in enumerate(payloads) if str(i) not in ids_set]
        if len(new_payloads) == len(payloads):
            return
        if not new_payloads:
            self._index_path(collection_name).unlink(missing_ok=True)
            self._payload_path(collection_name).unlink(missing_ok=True)
            return
        vectors = _openai_embed_batch([p.get("payload", {}).get("text", "") for p in new_payloads])
        vecs = _normalize(np.array(vectors, dtype=np.float32))
        import faiss
        idx = faiss.IndexFlatIP(vecs.shape[1])
        idx.add(vecs)
        faiss.write_index(idx, str(self._index_path(collection_name)))
        self._save_payloads(collection_name, new_payloads)

    def index_wisdom(self, org_id: str, objects: List[Dict[str, Any]], org_name: Optional[str] = None) -> int:
        collection_name = self._wisdom_collection_name(org_id, org_name)
        self._ensure_collection(collection_name)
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
                "groupByHint": group_hint,
                "org_id": org_id,
            })
        if not documents:
            return 0
        vectors = _openai_embed_batch(documents)
        vecs = _normalize(np.array(vectors, dtype=np.float32))
        import faiss
        index = faiss.IndexFlatIP(vecs.shape[1])
        index.add(vecs)
        faiss.write_index(index, str(self._index_path(collection_name)))
        self._save_payloads(collection_name, [{"id": i, "payload": p} for i, p in enumerate(payloads)])
        logger.info(f"Indexed {len(documents)} Wisdom objects for org {org_id} into FAISS {collection_name}")
        return len(documents)

    def search_wisdom(self, org_id: str, query: str, k: int = 3, org_name: Optional[str] = None) -> List[Dict]:
        try:
            collection_name = self._wisdom_collection_name(org_id, org_name)
            index, payloads = self._load_index(collection_name)
            if index is None or not payloads:
                return []
            qv = _normalize(np.array([_openai_embed(query)], dtype=np.float32))
            scores, indices = index.search(qv, min(k, len(payloads)))
            out = []
            for idx, score in zip(indices[0], scores[0]):
                if idx < 0 or idx >= len(payloads):
                    continue
                p = payloads[idx].get("payload", {})
                out.append({
                    "objectApiName": p.get("objectApiName"),
                    "label": p.get("label"),
                    "groupByHint": p.get("groupByHint"),
                    "fieldNames": p.get("fieldNames", []),
                    "score": float(score),
                })
            return out
        except Exception as e:
            logger.error(f"FAISS Wisdom search error for org {org_id}: {e}")
            return []
