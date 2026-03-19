"""
Validate Pinecone upsert (metadata + wisdom-like payload). Catches 400 Bad Request from Pinecone.

Requirement: Your Pinecone index must use dimension 1536 (OpenAI text-embedding-3-small).
Create the index in Pinecone Console with dimension 1536, then use its host URL.

Run from repo root:
  python apps/ai-service/tests/test_pinecone_upsert_validation.py
Set env (or use .env):
  PINECONE_API_KEY=your_key
  PINECONE_HOST=https://your-index.svc.region.pinecone.io
  OPENAI_API_KEY=your_openai_key   (optional; if set, uses real embedding for dimension)
"""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

try:
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).resolve().parent.parent.parent.parent / ".env")
except Exception:
    pass

VECTOR_SIZE = 1536
TEST_NAMESPACE = "test_pinecone_validation"


def run():
    api_key = os.environ.get("PINECONE_API_KEY", "").strip()
    host = os.environ.get("PINECONE_HOST", "").strip()
    if not api_key or not host:
        print("SKIP: Set PINECONE_API_KEY and PINECONE_HOST to run (e.g. from Connect Vector).")
        print("  Example: set PINECONE_API_KEY=your_key PINECONE_HOST=https://your-index.svc.region.pinecone.io")
        print("  Then: python apps/ai-service/tests/test_pinecone_upsert_validation.py")
        return

    # Build one wisdom-like payload (same shape as index_wisdom)
    org_id = "test-org-id"
    payload = {
        "text": "Object: Account. Label: Account. Fields: Name, Id. Use for: account, records, chart.",
        "objectApiName": "Account",
        "label": "Account",
        "fieldNames": ["Name", "Id", "Type"],
        "groupByHint": "Account_Name",
        "org_id": org_id,
    }

    from app.services.vectorstore_pinecone import (
        PineconeVectorStore,
        _pinecone_metadata,
        VECTOR_SIZE as PC_VECTOR_SIZE,
    )

    meta = _pinecone_metadata(payload)
    assert "groupByHint" in meta and meta["groupByHint"] == "Account_Name"
    assert None not in meta.values()

    # Vector: use OpenAI if available so dimension matches index; else dummy
    vector = [0.0] * PC_VECTOR_SIZE
    if os.environ.get("OPENAI_API_KEY"):
        try:
            from app.services.vectorstore_pinecone import _openai_embed_batch
            vector = _openai_embed_batch(["Account object for testing"])[0]
        except Exception as e:
            print("Warning: OpenAI embed failed, using dummy vector:", e)

    store = PineconeVectorStore(api_key=api_key, host=host)
    index = store._get_index()

    try:
        vectors_payload = [
            {"id": "wisdom_test_Account", "values": vector, "metadata": meta}
        ]
        index.upsert(vectors=vectors_payload, namespace=TEST_NAMESPACE)
        print("OK: Pinecone upsert succeeded (wisdom-like metadata).")
    except Exception as e:
        body = getattr(e, "body", None) or ""
        if isinstance(body, bytes):
            body = body.decode("utf-8", errors="replace")
        msg = str(e)
        if "dimension" in msg.lower() or "dimension" in str(body).lower():
            dim = PC_VECTOR_SIZE
            print("FAIL: Dimension mismatch.")
            print(f"  This app is configured for {dim} dimensions (see OPENAI_EMBEDDING_MODEL and VECTOR_SIZE).")
            print("  Your Pinecone index has a different dimension (see error below).")
            print(f"  Fix: In Pinecone Console, create a NEW index with dimension {dim},")
            print("       then set PINECONE_HOST to that index's host URL.")
            print("  Error:", msg)
            if body:
                print("  Response:", body)
            sys.exit(1)
        print("FAIL: Pinecone upsert error:", type(e).__name__, msg)
        if body:
            print("Response body:", body)
        raise

    try:
        if hasattr(index, "delete_namespace"):
            index.delete_namespace(namespace=TEST_NAMESPACE)
        else:
            index.delete(delete_all=True, namespace=TEST_NAMESPACE)
        print("OK: Test namespace deleted.")
    except Exception as e:
        print("Warning: Delete test namespace failed:", e)

    print("Pinecone validation done.")


if __name__ == "__main__":
    run()
