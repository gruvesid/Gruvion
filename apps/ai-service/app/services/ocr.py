"""
Phase C.2: OCR Service for Image Text Extraction

Uses Tesseract OCR for extracting text from images.
Fallback: OpenAI Vision API if Tesseract unavailable.

Dependencies:
    pip install pytesseract pillow
    System: apt install tesseract-ocr (Linux) or brew install tesseract (Mac)
             Windows: download installer from GitHub
"""
import io
import os
import logging
from typing import Optional, Tuple
from dataclasses import dataclass

logger = logging.getLogger(__name__)

# Check if Tesseract is available
TESSERACT_AVAILABLE = False
try:
    import pytesseract
    from PIL import Image, ImageEnhance, ImageFilter
    # Try a simple test
    pytesseract.get_tesseract_version()
    TESSERACT_AVAILABLE = True
    logger.info("Tesseract OCR available")
except Exception as e:
    logger.warning(f"Tesseract OCR not available: {e}")


@dataclass
class OCRResult:
    """Result of OCR extraction."""
    text: str
    confidence: float
    language: str
    method: str
    image_width: int = 0
    image_height: int = 0


def _preprocess_image(image: 'Image.Image') -> 'Image.Image':
    """
    Preprocess image to improve OCR accuracy.
    - Convert to grayscale
    - Increase contrast
    - Apply sharpening
    - Remove noise
    """
    # Convert to grayscale
    if image.mode != 'L':
        image = image.convert('L')

    # Increase contrast
    enhancer = ImageEnhance.Contrast(image)
    image = enhancer.enhance(1.5)

    # Sharpen
    image = image.filter(ImageFilter.SHARPEN)

    # Optionally resize if too small (OCR works better on larger images)
    min_width = 800
    if image.width < min_width:
        ratio = min_width / image.width
        new_height = int(image.height * ratio)
        image = image.resize((min_width, new_height), Image.Resampling.LANCZOS)

    return image


def extract_text_tesseract(
    image_data: bytes,
    language: str = "eng",
    preprocess: bool = True,
) -> OCRResult:
    """
    Extract text from image using Tesseract OCR.

    Args:
        image_data: Raw image bytes (PNG, JPEG, etc.)
        language: Tesseract language code (eng, deu, fra, spa, etc.)
        preprocess: Apply preprocessing to improve accuracy

    Returns:
        OCRResult with extracted text and metadata
    """
    if not TESSERACT_AVAILABLE:
        raise RuntimeError("Tesseract OCR is not installed. Install with: pip install pytesseract && apt install tesseract-ocr")

    try:
        # Load image
        image = Image.open(io.BytesIO(image_data))
        original_width, original_height = image.size

        # Preprocess
        if preprocess:
            image = _preprocess_image(image)

        # Run OCR with detailed output
        ocr_data = pytesseract.image_to_data(image, lang=language, output_type=pytesseract.Output.DICT)

        # Extract text and calculate average confidence
        texts = []
        confidences = []
        for i, text in enumerate(ocr_data['text']):
            conf = int(ocr_data['conf'][i])
            if text.strip() and conf > 0:
                texts.append(text)
                confidences.append(conf)

        full_text = " ".join(texts)
        avg_confidence = sum(confidences) / len(confidences) if confidences else 0

        return OCRResult(
            text=full_text.strip(),
            confidence=avg_confidence / 100.0,
            language=language,
            method="tesseract",
            image_width=original_width,
            image_height=original_height,
        )

    except Exception as e:
        logger.error(f"Tesseract OCR error: {e}")
        raise


def extract_text_openai_vision(
    image_data: bytes,
    detail: str = "high",
) -> OCRResult:
    """
    Extract text from image using OpenAI Vision API.
    Fallback when Tesseract is unavailable or for complex images.

    Args:
        image_data: Raw image bytes
        detail: "low", "high", or "auto" - affects accuracy and cost

    Returns:
        OCRResult with extracted text
    """
    import base64
    import httpx
    from app.config import settings

    if not settings.openai_api_key:
        raise RuntimeError("OpenAI API key not configured for Vision OCR")

    try:
        # Load image to get dimensions
        image = Image.open(io.BytesIO(image_data))
        width, height = image.size

        # Convert to base64
        b64_image = base64.b64encode(image_data).decode('utf-8')

        # Determine MIME type
        format_lower = image.format.lower() if image.format else 'png'
        mime_type = f"image/{format_lower}"
        if format_lower == 'jpg':
            mime_type = "image/jpeg"

        response = httpx.post(
            "https://api.openai.com/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {settings.openai_api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": "gpt-4o",
                "messages": [
                    {
                        "role": "user",
                        "content": [
                            {
                                "type": "text",
                                "text": "Extract ALL text visible in this image. Return only the extracted text, preserving layout where possible. Do not add any commentary or explanations.",
                            },
                            {
                                "type": "image_url",
                                "image_url": {
                                    "url": f"data:{mime_type};base64,{b64_image}",
                                    "detail": detail,
                                },
                            },
                        ],
                    }
                ],
                "max_tokens": 4096,
            },
            timeout=60.0,
        )

        response.raise_for_status()
        result = response.json()
        extracted_text = result['choices'][0]['message']['content']

        return OCRResult(
            text=extracted_text.strip(),
            confidence=0.9,  # OpenAI doesn't provide confidence
            language="auto",
            method="openai_vision",
            image_width=width,
            image_height=height,
        )

    except Exception as e:
        logger.error(f"OpenAI Vision OCR error: {e}")
        raise


def extract_text_from_image(
    image_data: bytes,
    language: str = "eng",
    prefer_openai: bool = False,
) -> OCRResult:
    """
    Extract text from image, choosing best available method.

    Args:
        image_data: Raw image bytes
        language: Language hint for Tesseract
        prefer_openai: Use OpenAI Vision even if Tesseract available

    Returns:
        OCRResult with extracted text
    """
    # If OpenAI preferred and available
    if prefer_openai:
        try:
            return extract_text_openai_vision(image_data)
        except Exception as e:
            logger.warning(f"OpenAI Vision failed, falling back: {e}")

    # Try Tesseract first
    if TESSERACT_AVAILABLE:
        try:
            result = extract_text_tesseract(image_data, language=language)
            # If confidence is too low, try OpenAI
            if result.confidence < 0.4 and result.text:
                logger.info(f"Tesseract confidence low ({result.confidence:.2f}), trying OpenAI")
                try:
                    return extract_text_openai_vision(image_data)
                except Exception:
                    pass  # Return Tesseract result anyway
            return result
        except Exception as e:
            logger.warning(f"Tesseract failed: {e}")

    # Fallback to OpenAI
    try:
        return extract_text_openai_vision(image_data)
    except Exception as e:
        logger.error(f"All OCR methods failed: {e}")
        raise RuntimeError("No OCR method available. Install Tesseract or configure OpenAI API key.")


def is_ocr_available() -> Tuple[bool, str]:
    """Check if any OCR method is available."""
    methods = []
    if TESSERACT_AVAILABLE:
        methods.append("tesseract")
    try:
        from app.config import settings
        if settings.openai_api_key:
            methods.append("openai_vision")
    except Exception:
        pass

    if methods:
        return True, ", ".join(methods)
    return False, "No OCR method available"


def get_supported_languages() -> list:
    """Get list of supported Tesseract languages."""
    if not TESSERACT_AVAILABLE:
        return ["eng"]

    try:
        langs = pytesseract.get_languages()
        return [l for l in langs if l != 'osd']
    except Exception:
        return ["eng"]
