"""
Validate Index-to-Qdrant naming and response shape (no live Qdrant required).
Run from repo root: python apps/ai-service/tests/test_vectorstore_naming.py
Or: cd apps/ai-service && python tests/test_vectorstore_naming.py
"""
import sys
from pathlib import Path

# Add app to path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services.vectorstore import (
    _slug_from_org_name,
    _short_org_id,
    _metadata_and_wisdom_names,
)


def run_tests():
    # slug
    assert _slug_from_org_name("Gruve POC Org") == "gruve_poc_org"
    assert _slug_from_org_name("  AbC  123  ") == "abc_123"
    assert _slug_from_org_name("") == ""
    assert _slug_from_org_name("   ") == ""

    # short_org_id
    assert _short_org_id("fffddd33-5ef6-4e54-9979-4eefe327027f") == "fffddd33"
    assert _short_org_id("abc") == "abc"
    assert _short_org_id("") == ""

    # names with org_name (readable)
    org_id = "fffddd33-5ef6-4e54-9979-4eefe327027f"
    org_name = "Gruve POC Org"
    meta, wisdom = _metadata_and_wisdom_names(org_id, org_name)
    assert meta == "metadata_gruve_poc_org_fffddd33"
    assert wisdom == "wisdom_gruve_poc_org_fffddd33"

    # names without org_name (legacy)
    meta, wisdom = _metadata_and_wisdom_names(org_id, None)
    assert meta == "org_fffddd33_5ef6_4e54_9979_4eefe327027f"
    assert wisdom == "wisdom_fffddd33_5ef6_4e54_9979_4eefe327027f"

    # IndexResponse has qdrant_url
    from app.models.response import IndexResponse

    r = IndexResponse(
        success=True,
        chunks_indexed=0,
        message="test",
        collections_after=["metadata_gruve_poc_org_fffddd33"],
        qdrant_url="http://localhost:6333",
    )
    assert r.qdrant_url == "http://localhost:6333"
    assert r.collections_after == ["metadata_gruve_poc_org_fffddd33"]


if __name__ == "__main__":
    run_tests()
    print("All vectorstore naming and IndexResponse checks passed.")
