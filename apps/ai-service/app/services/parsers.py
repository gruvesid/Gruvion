"""
Multi-format document parser for Orbit indexing (Phase 1.3).
Phase C.2: Added OCR support for images.
Supports: PDF, DOCX, PPTX, XLSX, HTML, CSV, TXT, MD, Markdown, RST, PNG, JPG, GIF, TIFF, BMP.
"""
import io
import logging
from typing import Optional, Tuple

logger = logging.getLogger(__name__)

# Image extensions that support OCR
IMAGE_EXTENSIONS = {"png", "jpg", "jpeg", "gif", "tiff", "tif", "bmp", "webp"}


def parse_document(content: bytes, filename: str, content_type: Optional[str] = None) -> str:
    """
    Extract plain text from file bytes based on extension or content_type.
    Returns extracted text suitable for chunking and indexing.
    """
    ext = _extension_from_filename(filename)
    mime = (content_type or "").strip().lower()
    ext = ext or _extension_from_mime(mime)

    if ext == "pdf":
        return _parse_pdf(content)
    if ext in ("txt", "md", "markdown", "rst"):
        return content.decode("utf-8", errors="replace")
    if ext == "csv":
        return _parse_csv(content)
    if ext == "docx":
        return _parse_docx(content)
    if ext in ("pptx", "ppt"):
        return _parse_pptx(content)
    if ext in ("xlsx", "xls"):
        return _parse_xlsx(content)
    if ext in ("html", "htm"):
        return _parse_html(content)
    if ext in IMAGE_EXTENSIONS:
        return _parse_image(content, filename)

    raise ValueError(
        f"Unsupported file type '.{ext or 'unknown'}'. "
        f"Supported: pdf, txt, md, csv, docx, pptx, xlsx, html, png, jpg, gif, tiff, bmp"
    )


def _extension_from_filename(filename: str) -> str:
    if not filename or "." not in filename:
        return ""
    return filename.rsplit(".", 1)[-1].lower().strip()


def _extension_from_mime(mime: str) -> str:
    mime_map = {
        "application/pdf": "pdf",
        "text/plain": "txt",
        "text/csv": "csv",
        "text/html": "html",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
        "application/msword": "doc",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
        "application/vnd.ms-powerpoint": "ppt",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
        "application/vnd.ms-excel": "xls",
        "text/markdown": "md",
        "image/png": "png",
        "image/jpeg": "jpg",
        "image/gif": "gif",
        "image/tiff": "tiff",
        "image/bmp": "bmp",
        "image/webp": "webp",
    }
    return mime_map.get(mime.split(";")[0].strip(), "")


def _parse_pdf(content: bytes) -> str:
    try:
        from pypdf import PdfReader
        reader = PdfReader(io.BytesIO(content))
        pages = []
        for p in reader.pages:
            t = p.extract_text()
            if t:
                pages.append(t)
        return "\n".join(pages)
    except Exception as e:
        logger.debug(f"pypdf failed: {e}, trying pdfplumber")
        try:
            import pdfplumber
            with pdfplumber.open(io.BytesIO(content)) as pdf:
                return "\n".join(p.extract_text() or "" for p in pdf.pages)
        except Exception as e2:
            raise ValueError(f"Could not parse PDF: {e2}") from e2


def _parse_docx(content: bytes) -> str:
    try:
        from docx import Document
        doc = Document(io.BytesIO(content))
        parts = []
        for para in doc.paragraphs:
            if para.text.strip():
                parts.append(para.text)
        for table in doc.tables:
            for row in table.rows:
                cells = [c.text.strip() for c in row.cells if c.text.strip()]
                if cells:
                    parts.append(" | ".join(cells))
        return "\n".join(parts)
    except ImportError as e:
        raise ValueError("python-docx not installed. pip install python-docx") from e
    except Exception as e:
        raise ValueError(f"Could not parse DOCX: {e}") from e


def _parse_pptx(content: bytes) -> str:
    try:
        from pptx import Presentation
        prs = Presentation(io.BytesIO(content))
        parts = []
        for slide in prs.slides:
            for shape in slide.shapes:
                if hasattr(shape, "text") and shape.text:
                    parts.append(shape.text.strip())
        return "\n".join(p for p in parts if p)
    except ImportError as e:
        raise ValueError("python-pptx not installed. pip install python-pptx") from e
    except Exception as e:
        raise ValueError(f"Could not parse PPTX: {e}") from e


def _parse_xlsx(content: bytes) -> str:
    try:
        from openpyxl import load_workbook
        wb = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
        parts = []
        for sheet in wb.worksheets:
            for row in sheet.iter_rows(values_only=True):
                cells = [str(c).strip() if c is not None else "" for c in row]
                line = " | ".join(c for c in cells if c)
                if line:
                    parts.append(line)
        wb.close()
        return "\n".join(parts)
    except ImportError as e:
        raise ValueError("openpyxl not installed. pip install openpyxl") from e
    except Exception as e:
        raise ValueError(f"Could not parse XLSX: {e}") from e


def _parse_html(content: bytes) -> str:
    try:
        from bs4 import BeautifulSoup
        soup = BeautifulSoup(content, "html.parser")
        # Remove script/style
        for tag in soup(["script", "style"]):
            tag.decompose()
        text = soup.get_text(separator="\n")
        lines = (line.strip() for line in text.splitlines())
        return "\n".join(line for line in lines if line)
    except ImportError as e:
        raise ValueError("beautifulsoup4 not installed. pip install beautifulsoup4") from e
    except Exception as e:
        raise ValueError(f"Could not parse HTML: {e}") from e


def _parse_csv(content: bytes) -> str:
    return content.decode("utf-8", errors="replace")


def _parse_image(content: bytes, filename: str = "") -> str:
    """
    Extract text from image using OCR.
    Uses Tesseract if available, falls back to OpenAI Vision.
    """
    try:
        from app.services.ocr import extract_text_from_image, is_ocr_available

        available, methods = is_ocr_available()
        if not available:
            raise ValueError(
                "OCR not available. Install Tesseract (pip install pytesseract && apt install tesseract-ocr) "
                "or configure OpenAI API key for Vision API."
            )

        result = extract_text_from_image(content)

        if not result.text.strip():
            logger.warning(f"OCR extracted no text from {filename}")
            return ""

        # Add metadata header
        header = f"[OCR extracted from {filename} using {result.method}]\n"
        header += f"[Confidence: {result.confidence:.2f}, Size: {result.image_width}x{result.image_height}]\n\n"

        return header + result.text

    except ImportError as e:
        raise ValueError(f"OCR dependencies not installed: {e}") from e
    except Exception as e:
        logger.error(f"Image OCR failed for {filename}: {e}")
        raise ValueError(f"Could not extract text from image: {e}") from e


def get_supported_formats() -> Tuple[list, list]:
    """Return lists of supported document and image formats."""
    doc_formats = ["pdf", "txt", "md", "markdown", "rst", "csv", "docx", "pptx", "xlsx", "html"]
    img_formats = list(IMAGE_EXTENSIONS)
    return doc_formats, img_formats
