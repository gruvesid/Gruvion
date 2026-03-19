"""
Phase 3.3 — Shared Knowledge Layer: ACL namespace and collection naming.
Used by cross-app search so each app only reads collections it is allowed to.
"""
from typing import List


def _safe(org_id: str) -> str:
    return (org_id or "").replace("-", "_").replace(" ", "_").strip()[:128]


class KnowledgeNamespace:
    """Namespace identifiers for org-scoped collections."""
    SHARED = "shared"   # All apps can read
    ORBIT = "orbit"     # Orbit private
    SENSE = "sense"     # Sense/Wisdom private
    SHIFT = "shift"     # Shift private


def get_collection(org_id: str, namespace: str) -> str:
    """Return Qdrant collection name for org + namespace. Matches get_collection_name(scope, org_id, app)."""
    if not org_id or not str(org_id).strip():
        raise ValueError("org_id is required for get_collection")
    safe = _safe(str(org_id).strip())
    ns = (namespace or "shared").strip().lower()
    return f"org_{safe}_{ns}"


def get_readable_collections(org_id: str, caller_app: str) -> List[str]:
    """
    Return collection names this caller_app is allowed to search.
    Shared is always readable; app-specific collection for the caller is also included.
    """
    if not org_id or not str(org_id).strip():
        return []
    app = (caller_app or "orbit").strip().lower()
    shared = get_collection(org_id, KnowledgeNamespace.SHARED)
    app_private = get_collection(org_id, app)
    return [shared, app_private]
