#!/usr/bin/env python3
"""
Standalone test: upsert points to Qdrant using ONLY raw HTTP (no qdrant_client).
Use this to validate that the request body we send does not trigger
"sparse_vectors - Extra inputs are not permitted" on Qdrant Cloud.

Run from repo root:
  python -m apps.ai-service.scripts.test_qdrant_http
Or from apps/ai-service (with .env in parent):
  python scripts/test_qdrant_http.py

Requires: pip install httpx python-dotenv
"""
import json
import os
import sys
import uuid

# Load .env from repo root (parent of apps/ai-service)
def _load_dotenv():
    try:
        import dotenv
        base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        for p in [os.path.join(base, ".env"), os.path.join(base, "..", "..", ".env")]:
            if os.path.isfile(p):
                dotenv.load_dotenv(p)
                return
    except ImportError:
        pass

_load_dotenv()

QDRANT_URL = os.environ.get("QDRANT_URL", "").strip()
QDRANT_API_KEY = os.environ.get("QDRANT_API_KEY", "").strip()
VECTOR_SIZE = 1536
TEST_COLLECTION = "test_wisdom_http_validation"


def main():
    import httpx

    if not QDRANT_URL:
        print("ERROR: Set QDRANT_URL in .env (e.g. https://xxx.cloud.qdrant.io)")
        sys.exit(1)

    base_url = QDRANT_URL.rstrip("/")
    if "cloud.qdrant.io" in base_url and ":6333" not in base_url and base_url.count(":") == 1:
        base_url = base_url + ":6333"
    headers = {"Content-Type": "application/json"}
    if QDRANT_API_KEY:
        headers["api-key"] = QDRANT_API_KEY

    # 1) Ensure collection exists (dense-only)
    coll_url = f"{base_url}/collections/{TEST_COLLECTION}"
    with httpx.Client(timeout=30.0) as client:
        r = client.get(coll_url, headers=headers)
        if r.status_code == 404:
            create_body = {"vectors": {"size": VECTOR_SIZE, "distance": "Cosine"}}
            r2 = client.put(coll_url, content=json.dumps(create_body), headers=headers)
            if r2.status_code not in (200, 201, 202):
                print(f"Create collection failed: {r2.status_code} {r2.text}")
                sys.exit(1)
            print(f"Created collection {TEST_COLLECTION}")
        elif r.status_code != 200:
            print(f"Get collection failed: {r.status_code} {r.text}")
            sys.exit(1)

    # 2) Upsert one point - ONLY id, vector, payload (no sparse_vectors)
    points_url = f"{base_url}/collections/{TEST_COLLECTION}/points?wait=true"
    # Qdrant accepts only UUID or unsigned int as point id
    point_id = str(uuid.uuid5(uuid.NAMESPACE_DNS, "test-wisdom-raw-http-1"))
    point = {
        "id": point_id,
        "vector": [0.1] * VECTOR_SIZE,
        "payload": {"text": "test object", "objectApiName": "Test"},
    }
    body = {"points": [point]}

    with httpx.Client(timeout=60.0) as client:
        r = client.put(points_url, content=json.dumps(body), headers=headers)

    if r.status_code in (200, 201, 202):
        print("OK: Raw HTTP upsert succeeded. Request body had only id, vector, payload.")
        print("If Index to Qdrant still fails, restart the AI service (it may be running old code).")
        return

    print(f"FAIL: {r.status_code}")
    print(r.text)
    if "sparse_vectors" in r.text or "Extra inputs" in r.text:
        print("\nThis is the same error as Index to Qdrant. The request we sent has no sparse_vectors;")
        print("if you still see it here, the server may be inferring or rejecting our format.")
    sys.exit(1)


if __name__ == "__main__":
    main()
