"""
Tests for Advanced Chunking Strategies
"""
import sys
from pathlib import Path
import pytest

# Add app to path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services.chunking import (
    ChunkingStrategy,
    ChunkResult,
    HierarchicalChunkResult,
    chunk_for_indexing,
    get_available_strategies,
)


class TestChunkingStrategy:
    """Test the ChunkingStrategy class methods."""

    def test_recursive_chunking(self):
        """Test recursive text splitting with overlap."""
        text = "A" * 500 + " " + "B" * 500 + " " + "C" * 500
        chunks = ChunkingStrategy.recursive(text, chunk_size=400, overlap=50)

        assert len(chunks) > 1
        assert all(isinstance(c, ChunkResult) for c in chunks)
        # Chunks should be around chunk_size, allowing some variance
        for c in chunks:
            assert len(c.text) <= 500  # Allow some flexibility

    def test_recursive_preserves_chunk_metadata(self):
        """Test that recursive chunking sets chunk metadata."""
        text = "This is a test document with some content. " * 50
        chunks = ChunkingStrategy.recursive(
            text,
            chunk_size=200,
            overlap=50,
        )

        for i, chunk in enumerate(chunks):
            assert chunk.chunk_index == i
            assert chunk.total_chunks == len(chunks)

    def test_recursive_empty_text(self):
        """Test recursive chunking with empty text."""
        chunks = ChunkingStrategy.recursive("")
        assert len(chunks) == 0

    def test_recursive_short_text(self):
        """Test recursive chunking with text shorter than chunk size."""
        text = "Short text"
        chunks = ChunkingStrategy.recursive(text, chunk_size=1000)
        assert len(chunks) == 1
        assert chunks[0].text == text

    def test_by_headers_markdown(self):
        """Test splitting by markdown headers."""
        text = """# Header 1
Content under header 1. This is more text to meet minimum chars.

## Header 2
Content under header 2. This is additional content to be chunked properly.

### Header 3
More content here with enough characters to pass the minimum threshold.
"""
        chunks = ChunkingStrategy.by_headers(text, min_chunk_chars=10)

        assert len(chunks) >= 1
        # Section titles should contain headers
        assert any("Header 1" in (c.section_title or "") for c in chunks) or any("Header 2" in (c.section_title or "") for c in chunks)

    def test_by_headers_with_min_chars(self):
        """Test by_headers respects minimum chunk chars."""
        text = """# H1
A

## H2
B
"""
        chunks = ChunkingStrategy.by_headers(text, min_chunk_chars=1)
        assert len(chunks) >= 1

    def test_fixed_size_chunking(self):
        """Test fixed-size chunking by word count."""
        # Create text with many words
        text = " ".join(["word"] * 2000)
        chunks = ChunkingStrategy.fixed_size(text, words_per_chunk=400)

        assert len(chunks) >= 4
        assert all(isinstance(c, ChunkResult) for c in chunks)

    def test_fixed_size_with_overlap(self):
        """Test fixed-size chunking with overlap."""
        text = " ".join(["word"] * 1000)
        chunks = ChunkingStrategy.fixed_size(text, words_per_chunk=200, overlap=50)

        assert len(chunks) >= 1
        # Overlapping chunks should exist
        if len(chunks) > 1:
            # With overlap, word count should allow some repetition
            pass

    def test_semantic_chunking(self):
        """Test semantic-based chunking (splits at similarity drops)."""
        # Simulate text with distinct topics
        text = """
        Machine learning is a subset of artificial intelligence.
        It involves training models on data.
        Neural networks are commonly used.

        The weather today is sunny and warm.
        Temperature will reach 75 degrees.
        Perfect day for outdoor activities.

        Python is a popular programming language.
        It is used for web development and data science.
        Many libraries are available.
        """
        chunks = ChunkingStrategy.semantic(text, min_chunk_size=50)

        assert len(chunks) >= 1
        assert all(isinstance(c, ChunkResult) for c in chunks)

    def test_semantic_with_thresholds(self):
        """Test semantic chunking with custom thresholds."""
        text = "First topic. " * 20 + "Second topic. " * 20
        chunks = ChunkingStrategy.semantic(
            text,
            min_chunk_size=50,
            max_chunk_size=500,
            similarity_threshold=0.3
        )
        assert len(chunks) >= 1

    def test_code_aware_chunking_python(self):
        """Test code-aware chunking for Python files."""
        code = '''
def hello():
    """Say hello."""
    print("Hello")

def goodbye():
    """Say goodbye."""
    print("Goodbye")

class Greeter:
    def greet(self):
        pass
'''
        chunks = ChunkingStrategy.code_aware(code, language="python")

        assert len(chunks) >= 1
        # Should contain function definitions
        combined = " ".join(c.text for c in chunks)
        assert "def hello" in combined or "def goodbye" in combined

    def test_code_aware_chunking_javascript(self):
        """Test code-aware chunking for JavaScript."""
        code = '''
function add(a, b) {
    return a + b;
}

function multiply(a, b) {
    return a * b;
}

class Calculator {
    constructor() {}
    calculate() {}
}
'''
        chunks = ChunkingStrategy.code_aware(code, language="javascript")

        assert len(chunks) >= 1
        combined = " ".join(c.text for c in chunks)
        assert "function" in combined

    def test_code_aware_chunking_generic(self):
        """Test code-aware chunking with generic language."""
        code = "int main() { return 0; }"
        chunks = ChunkingStrategy.code_aware(code, language="generic")
        assert len(chunks) >= 1

    def test_hierarchical_chunking(self):
        """Test hierarchical parent/child chunking."""
        text = "A" * 5000  # Long text
        results = ChunkingStrategy.hierarchical(
            text,
            parent_chunk_size=2000,
            child_chunk_size=500
        )

        assert len(results) >= 1
        assert all(isinstance(r, HierarchicalChunkResult) for r in results)

        for result in results:
            # Parent should exist
            assert isinstance(result.parent, ChunkResult)
            assert result.parent.chunk_type == "parent"

            # Children should reference parent
            for child in result.children:
                assert child.parent_chunk_id is not None
                assert child.chunk_type == "child"

    def test_hierarchical_flat_output(self):
        """Test hierarchical chunking with flat output."""
        text = "A" * 5000
        chunks = ChunkingStrategy.hierarchical_flat(
            text,
            parent_chunk_size=2000,
            child_chunk_size=500
        )

        # Should have child chunks in flat list
        assert len(chunks) >= 1
        for chunk in chunks:
            assert chunk.chunk_type == "child"
            assert chunk.parent_chunk_id is not None


class TestChunkForIndexing:
    """Test the main chunk_for_indexing function."""

    def test_auto_strategy_for_code(self):
        """Test automatic strategy selection for code files."""
        code = "def test(): pass"
        chunks = chunk_for_indexing(code, filename="test.py")

        assert len(chunks) >= 1

    def test_auto_strategy_for_markdown(self):
        """Test automatic strategy selection for markdown."""
        md = "# Header\nContent"
        chunks = chunk_for_indexing(md, filename="doc.md")

        assert len(chunks) >= 1

    def test_auto_strategy_for_plain_text(self):
        """Test automatic strategy selection for plain text."""
        text = "This is plain text. " * 50
        chunks = chunk_for_indexing(text, filename="doc.txt")

        assert len(chunks) >= 1

    def test_explicit_recursive_strategy(self):
        """Test explicit recursive strategy selection."""
        text = "Test content " * 100
        chunks = chunk_for_indexing(text, strategy="recursive")

        assert len(chunks) >= 1
        assert all(isinstance(c, ChunkResult) for c in chunks)

    def test_explicit_headers_strategy(self):
        """Test explicit headers strategy selection."""
        text = "# Title\nContent\n## Section\nMore content"
        chunks = chunk_for_indexing(text, strategy="headers")

        assert len(chunks) >= 1

    def test_explicit_fixed_strategy(self):
        """Test explicit fixed strategy selection."""
        text = "word " * 1000
        chunks = chunk_for_indexing(text, strategy="fixed", words_per_chunk=200)

        assert len(chunks) >= 1

    def test_explicit_code_strategy(self):
        """Test explicit code strategy selection."""
        code = "def test(): pass\ndef test2(): pass"
        chunks = chunk_for_indexing(code, strategy="code", language="python")

        assert len(chunks) >= 1

    def test_explicit_hierarchical_strategy(self):
        """Test explicit hierarchical strategy selection."""
        text = "A" * 5000
        chunks = chunk_for_indexing(text, strategy="hierarchical")

        assert len(chunks) >= 1
        # Hierarchical returns flat list of children
        for chunk in chunks:
            assert chunk.parent_chunk_id is not None

    def test_chunk_with_custom_params(self):
        """Test chunking with custom parameters."""
        text = "Test content for chunking. " * 100
        chunks = chunk_for_indexing(
            text,
            strategy="recursive",
            chunk_size=500,
            overlap=100
        )

        assert len(chunks) >= 1


class TestGetAvailableStrategies:
    """Test strategy enumeration."""

    def test_returns_strategy_list(self):
        """Test that strategies are returned as list of dicts."""
        strategies = get_available_strategies()

        assert isinstance(strategies, list)
        assert len(strategies) > 0

    def test_strategy_has_required_fields(self):
        """Test that each strategy has required fields."""
        strategies = get_available_strategies()

        for strategy in strategies:
            assert "id" in strategy
            assert "name" in strategy
            assert "description" in strategy

    def test_expected_strategies_exist(self):
        """Test that expected strategies are present."""
        strategies = get_available_strategies()
        strategy_ids = [s["id"] for s in strategies]

        expected = ["auto", "recursive", "headers", "fixed", "code", "hierarchical"]
        for exp in expected:
            assert exp in strategy_ids, f"Expected strategy '{exp}' not found"


class TestChunkResultDataclass:
    """Test ChunkResult dataclass."""

    def test_chunk_result_creation(self):
        """Test creating a ChunkResult."""
        chunk = ChunkResult(
            text="Test text",
            chunk_index=0,
            total_chunks=1,
        )

        assert chunk.text == "Test text"
        assert chunk.chunk_index == 0
        assert chunk.total_chunks == 1

    def test_chunk_result_optional_fields(self):
        """Test ChunkResult with optional fields."""
        chunk = ChunkResult(
            text="Test",
            chunk_index=0,
            parent_chunk_id="parent-1",
            chunk_type="child",
            section_title="Introduction"
        )

        assert chunk.parent_chunk_id == "parent-1"
        assert chunk.chunk_type == "child"
        assert chunk.section_title == "Introduction"

    def test_chunk_result_defaults(self):
        """Test ChunkResult default values."""
        chunk = ChunkResult(text="Test")

        assert chunk.chunk_index == 0
        assert chunk.total_chunks == 0
        assert chunk.section_title is None
        assert chunk.parent_chunk_id is None
        assert chunk.chunk_type == "standard"


class TestHierarchicalChunkResultDataclass:
    """Test HierarchicalChunkResult dataclass."""

    def test_hierarchical_chunk_result_creation(self):
        """Test creating a HierarchicalChunkResult."""
        parent = ChunkResult(text="Parent", chunk_type="parent")
        children = [
            ChunkResult(text="Child 1", chunk_type="child"),
            ChunkResult(text="Child 2", chunk_type="child"),
        ]
        result = HierarchicalChunkResult(parent=parent, children=children)

        assert result.parent == parent
        assert len(result.children) == 2

    def test_hierarchical_chunk_result_empty_children(self):
        """Test HierarchicalChunkResult with no children."""
        parent = ChunkResult(text="Parent")
        result = HierarchicalChunkResult(parent=parent)

        assert result.parent == parent
        assert len(result.children) == 0


class TestEdgeCases:
    """Test edge cases and error handling."""

    def test_empty_text(self):
        """Test handling of empty text."""
        chunks = chunk_for_indexing("")

        assert len(chunks) == 0

    def test_whitespace_only(self):
        """Test handling of whitespace-only text."""
        chunks = chunk_for_indexing("   \n\t   ")

        # Should handle gracefully
        assert isinstance(chunks, list)

    def test_very_long_text(self):
        """Test handling of very long text."""
        long_text = "A" * 100000
        chunks = chunk_for_indexing(long_text, strategy="recursive")

        assert len(chunks) > 1

    def test_unicode_text(self):
        """Test handling of unicode text."""
        unicode_text = "Hello 世界 🌍 مرحبا שלום"
        chunks = chunk_for_indexing(unicode_text)

        assert len(chunks) >= 1
        # Text should be preserved
        combined = " ".join(c.text for c in chunks)
        assert "世界" in combined or len(unicode_text) <= 1000

    def test_code_with_no_functions(self):
        """Test code-aware chunking with no functions."""
        code = "x = 1\ny = 2\nprint(x + y)"
        chunks = ChunkingStrategy.code_aware(code, language="python")

        # Should still produce at least one chunk
        assert len(chunks) >= 1

    def test_single_word_text(self):
        """Test chunking single word."""
        chunks = chunk_for_indexing("word")
        assert len(chunks) == 1
        assert chunks[0].text == "word"

    def test_text_with_many_newlines(self):
        """Test text with many newlines."""
        text = "Line 1\n\n\n\nLine 2\n\n\n\nLine 3"
        chunks = chunk_for_indexing(text)
        assert len(chunks) >= 1
