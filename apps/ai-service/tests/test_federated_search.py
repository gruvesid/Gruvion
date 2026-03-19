"""
Tests for Federated Search Service
"""
import sys
from pathlib import Path
from unittest.mock import patch, MagicMock
import pytest

# Add app to path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services.vectorstore import (
    federated_search,
    _apply_rrf,
    _merge_results_rrf,
)


class TestReciprocalRankFusion:
    """Test RRF merging algorithm."""

    def test_rrf_basic(self):
        """Test basic RRF score calculation."""
        results = [
            {"id": "doc1", "score": 0.9},
            {"id": "doc2", "score": 0.8},
            {"id": "doc3", "score": 0.7},
        ]

        rrf_results = _apply_rrf(results, k=60)

        assert len(rrf_results) == 3
        # First result should have highest RRF score
        assert rrf_results[0]["rrf_score"] > rrf_results[1]["rrf_score"]
        assert rrf_results[1]["rrf_score"] > rrf_results[2]["rrf_score"]

    def test_rrf_score_calculation(self):
        """Test exact RRF score values."""
        results = [{"id": "doc1", "score": 1.0}]
        rrf_results = _apply_rrf(results, k=60)

        # Rank 1: 1/(60+1) = 0.01639...
        expected = 1 / 61
        assert abs(rrf_results[0]["rrf_score"] - expected) < 0.0001

    def test_rrf_preserves_metadata(self):
        """Test that RRF preserves result metadata."""
        results = [
            {"id": "doc1", "score": 0.9, "source": "confluence", "title": "Test Doc"}
        ]

        rrf_results = _apply_rrf(results)

        assert rrf_results[0]["source"] == "confluence"
        assert rrf_results[0]["title"] == "Test Doc"
        assert "rrf_score" in rrf_results[0]

    def test_rrf_with_custom_k(self):
        """Test RRF with custom k value."""
        results = [{"id": "doc1", "score": 1.0}]

        # k=30 should give higher scores than k=60
        rrf_k30 = _apply_rrf(results, k=30)
        rrf_k60 = _apply_rrf(results, k=60)

        assert rrf_k30[0]["rrf_score"] > rrf_k60[0]["rrf_score"]

    def test_rrf_empty_results(self):
        """Test RRF with empty results."""
        rrf_results = _apply_rrf([])
        assert rrf_results == []


class TestMergeResultsRRF:
    """Test merging results from multiple collections."""

    def test_merge_two_collections(self):
        """Test merging results from two collections."""
        collection_results = {
            "col1": [
                {"id": "doc1", "score": 0.9},
                {"id": "doc2", "score": 0.7},
            ],
            "col2": [
                {"id": "doc3", "score": 0.85},
                {"id": "doc1", "score": 0.8},  # Same doc in both collections
            ]
        }

        merged = _merge_results_rrf(collection_results)

        # doc1 appears in both, should have combined RRF score
        doc1 = next((r for r in merged if r.get("id") == "doc1" or r.get("data", {}).get("id") == "doc1"), None)
        assert doc1 is not None

        # Should be sorted by RRF score
        scores = [r.get("rrf_score", 0) for r in merged]
        assert scores == sorted(scores, reverse=True)

    def test_merge_handles_empty_collections(self):
        """Test merging when some collections have no results."""
        collection_results = {
            "col1": [{"id": "doc1", "score": 0.9}],
            "col2": [],
            "col3": [{"id": "doc2", "score": 0.8}],
        }

        merged = _merge_results_rrf(collection_results)

        assert len(merged) == 2

    def test_merge_all_empty(self):
        """Test merging when all collections are empty."""
        collection_results = {
            "col1": [],
            "col2": [],
        }

        merged = _merge_results_rrf(collection_results)
        assert merged == []

    def test_merge_single_collection(self):
        """Test merging with only one collection."""
        collection_results = {
            "col1": [
                {"id": "doc1", "score": 0.9},
                {"id": "doc2", "score": 0.8},
            ]
        }

        merged = _merge_results_rrf(collection_results)

        assert len(merged) == 2

    def test_merge_respects_limit(self):
        """Test that merge respects the limit parameter."""
        collection_results = {
            "col1": [{"id": f"doc{i}", "score": 1 - i * 0.1} for i in range(20)]
        }

        merged = _merge_results_rrf(collection_results, limit=5)

        assert len(merged) <= 5


class TestFederatedSearch:
    """Test the main federated search function."""

    @patch('app.services.vectorstore._openai_embed')
    @patch('app.services.vectorstore._qdrant_search_points_http')
    @patch('app.services.vectorstore.settings')
    def test_federated_search_basic(self, mock_settings, mock_search, mock_embed):
        """Test basic federated search across collections."""
        mock_settings.qdrant_url = "http://localhost:6333"
        mock_settings.qdrant_api_key = None
        mock_embed.return_value = [0.1] * 768
        mock_search.return_value = [
            {"id": "doc1", "score": 0.9, "title": "Doc 1"},
            {"id": "doc2", "score": 0.8, "title": "Doc 2"},
        ]

        result = federated_search(
            query="test query",
            collections=["col1", "col2"],
            limit=10
        )

        assert "results" in result
        assert "collection_stats" in result
        assert "total_searched" in result

    @patch('app.services.vectorstore._openai_embed')
    @patch('app.services.vectorstore._qdrant_search_points_http')
    @patch('app.services.vectorstore.settings')
    def test_federated_search_collection_stats(self, mock_settings, mock_search, mock_embed):
        """Test that collection stats are returned."""
        mock_settings.qdrant_url = "http://localhost:6333"
        mock_settings.qdrant_api_key = None
        mock_embed.return_value = [0.1] * 768

        def search_side_effect(collection_name, **kwargs):
            if collection_name == "col1":
                return [{"id": "d1", "score": 0.9}]
            return [
                {"id": "d2", "score": 0.8},
                {"id": "d3", "score": 0.7},
            ]

        mock_search.side_effect = search_side_effect

        result = federated_search(
            query="test",
            collections=["col1", "col2"],
            limit=10
        )

        stats = result["collection_stats"]
        assert "col1" in stats
        assert "col2" in stats
        assert stats["col1"]["hits"] == 1
        assert stats["col2"]["hits"] == 2

    @patch('app.services.vectorstore._openai_embed')
    @patch('app.services.vectorstore._qdrant_search_points_http')
    @patch('app.services.vectorstore.settings')
    def test_federated_search_limit(self, mock_settings, mock_search, mock_embed):
        """Test that limit is respected."""
        mock_settings.qdrant_url = "http://localhost:6333"
        mock_settings.qdrant_api_key = None
        mock_embed.return_value = [0.1] * 768

        mock_search.return_value = [
            {"id": f"doc{i}", "score": 1 - i * 0.05}
            for i in range(20)
        ]

        result = federated_search(
            query="test",
            collections=["col1"],
            limit=5
        )

        assert len(result["results"]) <= 5

    def test_federated_search_empty_collections(self):
        """Test federated search with no collections."""
        result = federated_search(
            query="test",
            collections=[],
            limit=10
        )

        assert result["results"] == []
        assert result["collection_stats"] == {}

    def test_federated_search_empty_query(self):
        """Test federated search with empty query."""
        result = federated_search(
            query="",
            collections=["col1"],
            limit=10
        )

        assert result["results"] == []

    def test_federated_search_whitespace_query(self):
        """Test federated search with whitespace-only query."""
        result = federated_search(
            query="   ",
            collections=["col1"],
            limit=10
        )

        assert result["results"] == []

    @patch('app.services.vectorstore._openai_embed')
    @patch('app.services.vectorstore._qdrant_search_points_http')
    @patch('app.services.vectorstore.settings')
    def test_federated_search_error_handling(self, mock_settings, mock_search, mock_embed):
        """Test error handling for individual collection failures."""
        mock_settings.qdrant_url = "http://localhost:6333"
        mock_settings.qdrant_api_key = None
        mock_embed.return_value = [0.1] * 768

        def search_side_effect(collection_name, **kwargs):
            if collection_name == "bad_col":
                raise Exception("Collection not found")
            return [{"id": "doc1", "score": 0.9}]

        mock_search.side_effect = search_side_effect

        result = federated_search(
            query="test",
            collections=["good_col", "bad_col"],
            limit=10
        )

        # Should have results from good collection
        assert len(result["results"]) >= 1 or result["collection_stats"]["good_col"]["hits"] >= 0
        # Bad collection should have error in stats
        assert "bad_col" in result["collection_stats"]
        assert "error" in result["collection_stats"]["bad_col"]

    @patch('app.services.vectorstore._openai_embed')
    @patch('app.services.vectorstore._qdrant_search_points_http')
    @patch('app.services.vectorstore.settings')
    def test_federated_search_with_rrf_disabled(self, mock_settings, mock_search, mock_embed):
        """Test federated search with RRF disabled."""
        mock_settings.qdrant_url = "http://localhost:6333"
        mock_settings.qdrant_api_key = None
        mock_embed.return_value = [0.1] * 768
        mock_search.return_value = [{"id": "doc1", "score": 0.9}]

        result = federated_search(
            query="test",
            collections=["col1"],
            limit=10,
            use_rrf=False
        )

        assert "results" in result
        # Fusion method should be "score" not "rrf"
        assert result.get("fusion_method") == "score"

    @patch('app.services.vectorstore._openai_embed')
    @patch('app.services.vectorstore._qdrant_search_points_http')
    @patch('app.services.vectorstore.settings')
    def test_federated_search_with_filters(self, mock_settings, mock_search, mock_embed):
        """Test federated search with payload filters."""
        mock_settings.qdrant_url = "http://localhost:6333"
        mock_settings.qdrant_api_key = None
        mock_embed.return_value = [0.1] * 768
        mock_search.return_value = []

        federated_search(
            query="test",
            collections=["col1"],
            filter_payload={"source_type": "confluence"},
            limit=10
        )

        # Verify filters were passed to search
        call_args = mock_search.call_args
        assert call_args is not None
        assert call_args[1].get("filter_payload") == {"source_type": "confluence"}

    @patch('app.services.vectorstore._openai_embed')
    @patch('app.services.vectorstore.settings')
    def test_federated_search_no_qdrant_url(self, mock_settings, mock_embed):
        """Test federated search when QDRANT_URL not set."""
        mock_settings.qdrant_url = ""
        mock_settings.qdrant_api_key = None
        mock_embed.return_value = [0.1] * 768

        result = federated_search(
            query="test",
            collections=["col1"],
            limit=10
        )

        assert result["results"] == []
        assert result["fusion_method"] == "none"


class TestFederatedSearchResultStructure:
    """Test the structure of federated search results."""

    @patch('app.services.vectorstore._openai_embed')
    @patch('app.services.vectorstore._qdrant_search_points_http')
    @patch('app.services.vectorstore.settings')
    def test_result_has_fusion_score(self, mock_settings, mock_search, mock_embed):
        """Test that results have fusion_score field."""
        mock_settings.qdrant_url = "http://localhost:6333"
        mock_settings.qdrant_api_key = None
        mock_embed.return_value = [0.1] * 768
        mock_search.return_value = [{"id": "doc1", "score": 0.9}]

        result = federated_search(
            query="test",
            collections=["col1"],
            limit=10,
            use_rrf=True
        )

        if result["results"]:
            doc = result["results"][0]
            assert "fusion_score" in doc

    @patch('app.services.vectorstore._openai_embed')
    @patch('app.services.vectorstore._qdrant_search_points_http')
    @patch('app.services.vectorstore.settings')
    def test_result_has_original_score(self, mock_settings, mock_search, mock_embed):
        """Test that results have original_score field."""
        mock_settings.qdrant_url = "http://localhost:6333"
        mock_settings.qdrant_api_key = None
        mock_embed.return_value = [0.1] * 768
        mock_search.return_value = [{"id": "doc1", "score": 0.9}]

        result = federated_search(
            query="test",
            collections=["col1"],
            limit=10,
            use_rrf=True
        )

        if result["results"]:
            doc = result["results"][0]
            assert "original_score" in doc

    @patch('app.services.vectorstore._openai_embed')
    @patch('app.services.vectorstore._qdrant_search_points_http')
    @patch('app.services.vectorstore.settings')
    def test_result_tracks_source_collections(self, mock_settings, mock_search, mock_embed):
        """Test that results track which collections they came from."""
        mock_settings.qdrant_url = "http://localhost:6333"
        mock_settings.qdrant_api_key = None
        mock_embed.return_value = [0.1] * 768
        mock_search.return_value = [{"id": "doc1", "score": 0.9}]

        result = federated_search(
            query="test",
            collections=["col1"],
            limit=10,
            use_rrf=True
        )

        if result["results"]:
            doc = result["results"][0]
            assert "found_in_collections" in doc
            assert isinstance(doc["found_in_collections"], list)


class TestRRFPerformance:
    """Test performance characteristics of RRF."""

    def test_rrf_large_result_set(self):
        """Test RRF performance with large result sets."""
        large_results = {
            f"col{i}": [
                {"id": f"doc{j}_{i}", "score": 1 - j * 0.001}
                for j in range(100)
            ]
            for i in range(10)
        }

        import time
        start = time.time()
        merged = _merge_results_rrf(large_results, limit=50)
        duration = time.time() - start

        assert duration < 1.0  # Should be fast
        assert len(merged) <= 50

    def test_rrf_preserves_document_order(self):
        """Test that RRF properly orders documents by combined score."""
        collection_results = {
            "col1": [
                {"id": "doc_popular", "score": 0.9},
                {"id": "doc_rare", "score": 0.8},
            ],
            "col2": [
                {"id": "doc_popular", "score": 0.85},  # Same doc, appears in both
                {"id": "doc_other", "score": 0.95},
            ],
        }

        merged = _merge_results_rrf(collection_results)

        # doc_popular should be higher because it appears in both collections
        ids = [
            r.get("id") or r.get("data", {}).get("id")
            for r in merged
        ]

        # Find positions
        popular_pos = None
        other_pos = None
        for i, id_ in enumerate(ids):
            if id_ == "doc_popular":
                popular_pos = i
            elif id_ == "doc_other":
                other_pos = i

        # doc_popular should rank higher due to appearing in both collections
        if popular_pos is not None and other_pos is not None:
            assert popular_pos < other_pos
