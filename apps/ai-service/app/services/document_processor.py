import io
import hashlib
import logging
from typing import List, Dict, Any

import pypdf
import pdfplumber
from langchain_text_splitters import RecursiveCharacterTextSplitter

from app.config import settings

logger = logging.getLogger(__name__)


class DocumentProcessor:
    """Process uploaded PDF documents into chunks"""

    def __init__(self):
        self.text_splitter = RecursiveCharacterTextSplitter(
            chunk_size=1000,
            chunk_overlap=200,
            length_function=len,
            separators=["\n\n", "\n", ". ", " ", ""],
        )

    async def process_pdf(
        self,
        file_content: bytes,
        filename: str,
        document_id: str,
        category: str = None,
    ) -> Dict[str, Any]:
        """Process a PDF file into searchable chunks"""
        logger.info(f"Processing PDF: {filename}")

        try:
            text_content = self._extract_pdf_text(file_content)

            if not text_content.strip():
                return {"success": False, "error": "No text content found in PDF", "chunks": []}

            cleaned_text = self._clean_text(text_content)
            chunks = self._create_chunks(cleaned_text, filename, category)

            logger.info(f"Created {len(chunks)} chunks from {filename}")

            return {
                "success": True,
                "chunk_count": len(chunks),
                "chunks": chunks,
                "text_length": len(cleaned_text),
            }
        except Exception as e:
            logger.error(f"PDF processing error: {e}")
            return {"success": False, "error": str(e), "chunks": []}

    def _extract_pdf_text(self, file_content: bytes) -> str:
        """Extract text from PDF"""
        text_parts = []

        # Try pdfplumber first
        try:
            with pdfplumber.open(io.BytesIO(file_content)) as pdf:
                for page_num, page in enumerate(pdf.pages):
                    page_text = page.extract_text() or ""
                    if page_text.strip():
                        text_parts.append(page_text)
        except Exception as e:
            logger.warning(f"pdfplumber failed: {e}")

        # Fallback to pypdf
        if not text_parts:
            try:
                reader = pypdf.PdfReader(io.BytesIO(file_content))
                for page in reader.pages:
                    page_text = page.extract_text() or ""
                    if page_text.strip():
                        text_parts.append(page_text)
            except Exception as e:
                logger.warning(f"pypdf failed: {e}")

        return "\n\n".join(text_parts)

    def _clean_text(self, text: str) -> str:
        """Clean and normalize text"""
        import re

        text = re.sub(r"\n{3,}", "\n\n", text)
        text = re.sub(r" {2,}", " ", text)
        text = "".join(char for char in text if char.isprintable() or char in "\n\t")
        return text.strip()

    def _create_chunks(self, text: str, filename: str, category: str = None) -> List[Dict]:
        """Split text into chunks with metadata"""
        texts = self.text_splitter.split_text(text)

        chunks = []
        for idx, chunk_text in enumerate(texts):
            content_hash = hashlib.md5(chunk_text.encode()).hexdigest()

            section_title = None
            lines = chunk_text.split("\n")
            for line in lines[:3]:
                if line.strip() and len(line.strip()) < 100:
                    section_title = line.strip()
                    break

            chunks.append({
                "chunk_index": idx,
                "content": chunk_text,
                "content_hash": content_hash,
                "section_title": section_title,
                "metadata": {
                    "source": filename,
                    "category": category,
                    "chunk_index": idx,
                    "total_chunks": len(texts),
                },
            })

        return chunks


document_processor = DocumentProcessor()
