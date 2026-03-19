"""
Validate Qdrant upsert using dense-only raw HTTP (no sparse_vectors).

Background: Qdrant Cloud (and some server versions) validate the upsert body
as PointStruct with extra='forbid'. The qdrant-client Python library serializes
PointStruct and may include a 'sparse_vectors' field; the server then returns:
  500 "1 validation error for PointStruct\nsparse_vectors\n Extra inputs are not permitted"

Fix: Use raw HTTP PUT with body containing only id, vector, payload (no sparse_vectors).
This script verifies that _qdrant_put_points (dense-only) works against the configured Qdrant.

Run from repo root:
  python apps/ai-service/tests/test_qdrant_upsert_validation.py
Or with env:
  QDRANT_URL=https://xxx.cloud.qdrant.io QDRANT_API_KEY=key python apps/ai-service/tests/test_qdrant_upsert_validation.py
"""
import os
import sys
import uuid
from pathlib import Path

# Add app to path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

# Load env from repo root
try:
    from dotenv import load_dotenv
    _root = Path(__file__).resolve().parent.parent.parent.parent
    load_dotenv(_root / ".env")
except Exception:
    pass


def test_raw_http_upsert_dense_only():
    """Upsert points via raw HTTP (id, vector, payload only). Must not send sparse_vectors."""
    from app.services.vectorstore import _qdrant_put_points, _to_qdrant_id, VECTOR_SIZE
    from app.config import settings

    url = getattr(settings, "qdrant_url", None) or os.environ.get("QDRANT_URL", "")
    if not url or url.strip() == "":
        print("SKIP: QDRANT_URL not set. Set it to run live validation (e.g. QDRANT_URL=https://xxx.cloud.qdrant.io).")
        return

    # Use a unique collection name so we don't clash with real data
    test_collection = "test_upsert_validation_dense_only"
    # Create collection first (same as _ensure_collection: dense-only)
    try:
        from qdrant_client import QdrantClient
        from qdrant_client.http import models as qdrant_models
    except ImportError:
        print("SKIP: qdrant-client not installed.")
        return

    client = None
    try:
        url_fixed = url.rstrip("/")
        if "cloud.qdrant.io" in url_fixed and ":6333" not in url_fixed and url_fixed.count(":") == 1:
            url_fixed = url_fixed + ":6333"
        kwargs = {"url": url_fixed}
        api_key = getattr(settings, "qdrant_api_key", None) or os.environ.get("QDRANT_API_KEY")
        if api_key:
            kwargs["api_key"] = api_key
        client = QdrantClient(**kwargs)
    except Exception as e:
        print(f"SKIP: Could not connect to Qdrant: {e}")
        return

    try:
        # Create dense-only collection (no sparse)
        try:
            client.get_collection(test_collection)
            client.delete_collection(test_collection)
        except Exception:
            pass
        client.create_collection(
            collection_name=test_collection,
            vectors_config=qdrant_models.VectorParams(
                size=VECTOR_SIZE,
                distance=qdrant_models.Distance.COSINE,
            ),
        )

        # Build points with ONLY id, vector, payload (no sparse_vectors)
        point_id = str(_to_qdrant_id("test-point-1"))
        vector = [0.1] * VECTOR_SIZE  # dummy dense vector
        payload = {"source": "test_qdrant_upsert_validation", "text": "Dense-only upsert test"}

        points_body = [
            {"id": point_id, "vector": vector, "payload": payload},
        ]

        _qdrant_put_points(test_collection, points_body, wait=True)

        # Verify point exists
        info = client.get_collection(test_collection)
        count = getattr(info, "points_count", None)
        assert count is not None and count >= 1, f"Expected at least 1 point, got {count}"

        print("OK: Raw HTTP dense-only upsert succeeded (no sparse_vectors in body).")
    finally:
        try:
            client.delete_collection(test_collection)
        except Exception:
            pass


if __name__ == "__main__":
    test_raw_http_upsert_dense_only()
    print("Validation done.")
