"""
Document chunking strategies for RAG indexing.
Phase 1.2 of Orbit Implementation Roadmap.
Phase C.1: Advanced Chunking - semantic, code-aware, hierarchical.
"""
import re
import os
from dataclasses import dataclass, field
from typing import List, Optional, Tuple


@dataclass
class ChunkResult:
    """A single chunk with optional metadata."""
    text: str
    chunk_index: int = 0
    total_chunks: int = 0
    section_title: Optional[str] = None
    parent_chunk_id: Optional[str] = None
    chunk_type: str = "standard"


@dataclass
class HierarchicalChunkResult:
    """Parent + child chunks for hierarchical retrieval."""
    parent: ChunkResult
    children: List[ChunkResult] = field(default_factory=list)


class ChunkingStrategy:
    """Chunking strategies for different document types."""

    @staticmethod
    def recursive(
        text: str,
        chunk_size: int = 1000,
        overlap: int = 200,
        separators: Optional[List[str]] = None,
    ) -> List[ChunkResult]:
        """
        Recursively split text by separators, trying to keep semantic units together.
        Default separators: paragraph, line, sentence, word.
        """
        if not text or not text.strip():
            return []
        text = text.strip()
        if len(text) <= chunk_size:
            return [ChunkResult(text=text, chunk_index=0, total_chunks=1)]

        if separators is None:
            separators = ["\n\n", "\n", ". ", " "]

        def _split(s: str, seps: List[str]) -> List[str]:
            if not s.strip():
                return []
            if not seps:
                chunks = []
                for i in range(0, len(s), chunk_size - overlap):
                    chunk = s[i : i + chunk_size]
                    if chunk.strip():
                        chunks.append(chunk)
                return chunks
            sep = seps[0]
            parts = s.split(sep)
            if len(parts) == 1:
                return _split(s, seps[1:])
            result = []
            current = ""
            for part in parts:
                candidate = (current + sep + part) if current else part
                if len(candidate) <= chunk_size:
                    current = candidate
                else:
                    if current.strip():
                        result.append(current.strip())
                    if len(part) > chunk_size:
                        result.extend(_split(part, seps[1:]))
                        current = ""
                    else:
                        overlap_text = current[-overlap:] if overlap and len(current) > overlap else ""
                        current = overlap_text + sep + part if overlap_text else part
            if current.strip():
                result.append(current.strip())
            return result

        raw = _split(text, separators)
        if not raw:
            # Fallback: fixed-size chunks
            raw = [text[i : i + chunk_size] for i in range(0, len(text), chunk_size - overlap)]
            raw = [c.strip() for c in raw if c.strip()]

        return [
            ChunkResult(text=t, chunk_index=i, total_chunks=len(raw))
            for i, t in enumerate(raw)
        ]

    @staticmethod
    def by_headers(text: str, min_chunk_chars: int = 100) -> List[ChunkResult]:
        """
        Split by markdown headers (# ## ### etc). Preserves section structure.
        """
        if not text or not text.strip():
            return []
        text = text.strip()

        # Match headers: # Title, ## Section, ### Subsection
        header_pattern = re.compile(r"^(#{1,6})\s+(.+)$", re.MULTILINE)
        parts: List[tuple[str, str]] = []
        last_end = 0
        current_title = "Introduction"

        for m in header_pattern.finditer(text):
            header_text = text[last_end : m.start()].strip()
            if header_text and len(header_text) >= min_chunk_chars:
                parts.append((current_title, header_text))
            current_title = m.group(2).strip()
            last_end = m.end()

        if last_end < len(text):
            header_text = text[last_end:].strip()
            if header_text:
                parts.append((current_title, header_text))

        if not parts:
            # No headers found, fall back to recursive
            return ChunkingStrategy.recursive(text)

        total = len(parts)
        return [
            ChunkResult(text=t, chunk_index=i, total_chunks=total, section_title=title)
            for i, (title, t) in enumerate(parts)
        ]

    @staticmethod
    def fixed_size(
        text: str,
        words_per_chunk: int = 800,
        overlap: int = 80,
    ) -> List[ChunkResult]:
        """
        Split by fixed word count with overlap. Matches original Orbit chunking.
        """
        if not text or not text.strip():
            return []
        words = text.split()
        if not words:
            return [ChunkResult(text=text[:3000], chunk_index=0, total_chunks=1)]

        step = max(1, words_per_chunk - overlap)
        chunks: List[str] = []
        i = 0
        while i < len(words):
            chunk = " ".join(words[i : i + words_per_chunk])
            if chunk.strip():
                chunks.append(chunk)
            if i + words_per_chunk >= len(words):
                break
            i += step

        if not chunks:
            chunks = [text[:3000]]

        return [
            ChunkResult(text=c, chunk_index=j, total_chunks=len(chunks))
            for j, c in enumerate(chunks)
        ]

    @staticmethod
    def semantic(
        text: str,
        min_chunk_size: int = 200,
        max_chunk_size: int = 1500,
        similarity_threshold: float = 0.5,
    ) -> List[ChunkResult]:
        """
        Semantic chunking: split at similarity drops between sentences.
        Uses sentence embeddings to find natural topic boundaries.
        Falls back to recursive if embeddings unavailable.
        """
        if not text or not text.strip():
            return []
        text = text.strip()

        # Split into sentences
        sentence_pattern = re.compile(r'(?<=[.!?])\s+(?=[A-Z])')
        sentences = sentence_pattern.split(text)
        sentences = [s.strip() for s in sentences if s.strip()]

        if len(sentences) <= 3:
            return ChunkingStrategy.recursive(text, chunk_size=max_chunk_size)

        try:
            # Try to compute embeddings for similarity comparison
            from app.services.vectorstore import _openai_embed_batch
            embeddings = _openai_embed_batch(sentences)

            if not embeddings or len(embeddings) != len(sentences):
                raise ValueError("Embedding mismatch")

            # Compute cosine similarity between consecutive sentences
            import numpy as np

            def cosine_sim(a: List[float], b: List[float]) -> float:
                a_np, b_np = np.array(a), np.array(b)
                return float(np.dot(a_np, b_np) / (np.linalg.norm(a_np) * np.linalg.norm(b_np) + 1e-9))

            # Find split points where similarity drops below threshold
            split_indices: List[int] = [0]
            for i in range(len(sentences) - 1):
                sim = cosine_sim(embeddings[i], embeddings[i + 1])
                if sim < similarity_threshold:
                    split_indices.append(i + 1)
            split_indices.append(len(sentences))

            # Create chunks from split points
            chunks: List[str] = []
            for i in range(len(split_indices) - 1):
                chunk_sentences = sentences[split_indices[i]:split_indices[i + 1]]
                chunk_text = " ".join(chunk_sentences)
                # Enforce size limits
                if len(chunk_text) < min_chunk_size and chunks:
                    chunks[-1] = chunks[-1] + " " + chunk_text
                elif len(chunk_text) > max_chunk_size:
                    # Split large chunks recursively
                    sub_chunks = ChunkingStrategy.recursive(chunk_text, chunk_size=max_chunk_size)
                    chunks.extend([c.text for c in sub_chunks])
                else:
                    chunks.append(chunk_text)

            return [
                ChunkResult(text=c, chunk_index=i, total_chunks=len(chunks), chunk_type="semantic")
                for i, c in enumerate(chunks)
            ]

        except Exception:
            # Fallback to recursive if embeddings fail
            return ChunkingStrategy.recursive(text, chunk_size=max_chunk_size)

    @staticmethod
    def code_aware(
        text: str,
        language: Optional[str] = None,
        max_chunk_size: int = 2000,
    ) -> List[ChunkResult]:
        """
        Code-aware chunking: split by function/class/method boundaries.
        Preserves code structure for better context in RAG.
        """
        if not text or not text.strip():
            return []
        text = text.strip()

        # Detect language from content if not provided
        if not language:
            if re.search(r'\bdef\s+\w+\s*\(', text):
                language = "python"
            elif re.search(r'\bfunction\s+\w+\s*\(', text) or re.search(r'\bconst\s+\w+\s*=\s*\(', text):
                language = "javascript"
            elif re.search(r'\bclass\s+\w+.*\{', text):
                language = "java"  # or C#, TypeScript, etc.
            else:
                language = "generic"

        chunks: List[Tuple[str, str]] = []  # (section_title, text)

        if language == "python":
            # Split by class and function definitions
            pattern = re.compile(
                r'^(class\s+(\w+).*?:|def\s+(\w+)\s*\()',
                re.MULTILINE
            )
            matches = list(pattern.finditer(text))

            if not matches:
                return ChunkingStrategy.recursive(text, chunk_size=max_chunk_size)

            # Add preamble (imports, module docstring)
            if matches[0].start() > 50:
                preamble = text[:matches[0].start()].strip()
                if preamble:
                    chunks.append(("Module Header", preamble))

            # Extract each function/class
            for i, match in enumerate(matches):
                name = match.group(2) or match.group(3) or "Unknown"
                start = match.start()
                end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
                block = text[start:end].strip()
                if block:
                    chunks.append((f"{'class' if match.group(2) else 'def'} {name}", block))

        elif language in ("javascript", "typescript"):
            # Split by function/const/class definitions
            pattern = re.compile(
                r'^((?:export\s+)?(?:async\s+)?(?:function|const|class)\s+(\w+))',
                re.MULTILINE
            )
            matches = list(pattern.finditer(text))

            if not matches:
                return ChunkingStrategy.recursive(text, chunk_size=max_chunk_size)

            if matches[0].start() > 50:
                preamble = text[:matches[0].start()].strip()
                if preamble:
                    chunks.append(("Imports & Setup", preamble))

            for i, match in enumerate(matches):
                name = match.group(2) or "Unknown"
                start = match.start()
                end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
                block = text[start:end].strip()
                if block:
                    chunks.append((name, block))

        else:
            # Generic: split by curly brace blocks or functions
            pattern = re.compile(
                r'^(?:public|private|protected|static|\s)*(?:class|interface|function|def)\s+(\w+)',
                re.MULTILINE
            )
            matches = list(pattern.finditer(text))

            if not matches:
                return ChunkingStrategy.recursive(text, chunk_size=max_chunk_size)

            for i, match in enumerate(matches):
                name = match.group(1)
                start = match.start()
                end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
                block = text[start:end].strip()
                if block:
                    chunks.append((name, block))

        if not chunks:
            return ChunkingStrategy.recursive(text, chunk_size=max_chunk_size)

        # Enforce max size
        result: List[ChunkResult] = []
        for title, chunk_text in chunks:
            if len(chunk_text) > max_chunk_size:
                sub_chunks = ChunkingStrategy.recursive(chunk_text, chunk_size=max_chunk_size)
                for j, sc in enumerate(sub_chunks):
                    result.append(ChunkResult(
                        text=sc.text,
                        chunk_index=len(result),
                        total_chunks=0,
                        section_title=f"{title} (part {j+1})",
                        chunk_type="code"
                    ))
            else:
                result.append(ChunkResult(
                    text=chunk_text,
                    chunk_index=len(result),
                    total_chunks=0,
                    section_title=title,
                    chunk_type="code"
                ))

        # Update total_chunks
        for i, r in enumerate(result):
            r.total_chunks = len(result)
            r.chunk_index = i

        return result

    @staticmethod
    def hierarchical(
        text: str,
        parent_chunk_size: int = 2000,
        child_chunk_size: int = 500,
        child_overlap: int = 50,
    ) -> List[HierarchicalChunkResult]:
        """
        Hierarchical chunking: create parent chunks for context, child chunks for retrieval.
        - Search returns child chunks (more precise)
        - RAG context uses parent chunks (more complete)
        """
        if not text or not text.strip():
            return []
        text = text.strip()

        # First, create parent chunks
        parent_chunks = ChunkingStrategy.recursive(text, chunk_size=parent_chunk_size, overlap=200)

        results: List[HierarchicalChunkResult] = []

        for parent in parent_chunks:
            parent.chunk_type = "parent"
            parent_id = f"parent_{parent.chunk_index}"

            # Create child chunks from parent text
            children: List[ChunkResult] = []
            child_texts = ChunkingStrategy.recursive(
                parent.text,
                chunk_size=child_chunk_size,
                overlap=child_overlap
            )

            for j, child in enumerate(child_texts):
                children.append(ChunkResult(
                    text=child.text,
                    chunk_index=j,
                    total_chunks=len(child_texts),
                    section_title=parent.section_title,
                    parent_chunk_id=parent_id,
                    chunk_type="child"
                ))

            results.append(HierarchicalChunkResult(parent=parent, children=children))

        return results

    @staticmethod
    def hierarchical_flat(
        text: str,
        parent_chunk_size: int = 2000,
        child_chunk_size: int = 500,
    ) -> List[ChunkResult]:
        """
        Hierarchical chunking returning flat list (children only, with parent_chunk_id reference).
        Use this for indexing child chunks while storing parent mapping.
        """
        hierarchical = ChunkingStrategy.hierarchical(
            text,
            parent_chunk_size=parent_chunk_size,
            child_chunk_size=child_chunk_size
        )

        result: List[ChunkResult] = []
        for h in hierarchical:
            for child in h.children:
                child.chunk_index = len(result)
                result.append(child)

        for i, r in enumerate(result):
            r.total_chunks = len(result)

        return result


def chunk_for_indexing(
    text: str,
    filename: str = "",
    strategy: str = "auto",
    **kwargs,
) -> List[ChunkResult]:
    """
    Chunk text for indexing. Strategy:
    - "auto": smart detection based on content type
    - "recursive": recursive split (default for prose)
    - "headers": by_headers (for markdown)
    - "fixed": fixed word count
    - "semantic": split at topic boundaries (requires embeddings)
    - "code": code-aware chunking (for source files)
    - "hierarchical": parent/child chunks (returns children with parent refs)
    """
    if not text or not text.strip():
        return []

    ext = (filename.rsplit(".", 1)[-1].lower() if "." in filename else "")

    # Content type detection
    is_markdown = ext in ("md", "markdown", "rst") or (
        ext in ("txt", "") and bool(re.search(r"^#{1,6}\s+\w", text, re.MULTILINE))
    )
    is_code = ext in (
        "py", "js", "ts", "jsx", "tsx", "java", "cs", "cpp", "c", "go", "rs",
        "rb", "php", "swift", "kt", "scala", "sh", "bash", "sql"
    )

    if strategy == "auto":
        if is_code:
            strategy = "code"
        elif is_markdown:
            strategy = "headers"
        else:
            strategy = "recursive"

    if strategy == "headers":
        return ChunkingStrategy.by_headers(text, min_chunk_chars=kwargs.get("min_chunk_chars", 100))
    if strategy == "recursive":
        return ChunkingStrategy.recursive(
            text,
            chunk_size=kwargs.get("chunk_size", 1000),
            overlap=kwargs.get("overlap", 200)
        )
    if strategy == "fixed":
        return ChunkingStrategy.fixed_size(
            text,
            words_per_chunk=kwargs.get("words_per_chunk", 800),
            overlap=kwargs.get("overlap", 80)
        )
    if strategy == "semantic":
        return ChunkingStrategy.semantic(
            text,
            min_chunk_size=kwargs.get("min_chunk_size", 200),
            max_chunk_size=kwargs.get("max_chunk_size", 1500),
            similarity_threshold=kwargs.get("similarity_threshold", 0.5)
        )
    if strategy == "code":
        language = kwargs.get("language")
        if not language and ext:
            lang_map = {
                "py": "python", "js": "javascript", "ts": "typescript",
                "jsx": "javascript", "tsx": "typescript",
                "java": "java", "cs": "java", "cpp": "generic", "c": "generic",
                "go": "generic", "rs": "generic", "rb": "python",
            }
            language = lang_map.get(ext, "generic")
        return ChunkingStrategy.code_aware(
            text,
            language=language,
            max_chunk_size=kwargs.get("max_chunk_size", 2000)
        )
    if strategy == "hierarchical":
        return ChunkingStrategy.hierarchical_flat(
            text,
            parent_chunk_size=kwargs.get("parent_chunk_size", 2000),
            child_chunk_size=kwargs.get("child_chunk_size", 500)
        )

    return ChunkingStrategy.recursive(text)


def get_available_strategies() -> List[dict]:
    """Return list of available chunking strategies with descriptions."""
    return [
        {
            "id": "auto",
            "name": "Auto-detect",
            "description": "Automatically choose best strategy based on content type",
        },
        {
            "id": "recursive",
            "name": "Recursive",
            "description": "Split by paragraphs, then sentences, then words (best for prose)",
        },
        {
            "id": "headers",
            "name": "By Headers",
            "description": "Split by markdown headers (# ## ###)",
        },
        {
            "id": "fixed",
            "name": "Fixed Size",
            "description": "Split by fixed word count with overlap",
        },
        {
            "id": "semantic",
            "name": "Semantic",
            "description": "Split at topic boundaries using sentence embeddings",
        },
        {
            "id": "code",
            "name": "Code-Aware",
            "description": "Split by function/class definitions (for source code)",
        },
        {
            "id": "hierarchical",
            "name": "Hierarchical",
            "description": "Create parent chunks for context, child chunks for retrieval",
        },
    ]
