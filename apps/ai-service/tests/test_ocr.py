"""
Tests for OCR Service
"""
import sys
import io
from pathlib import Path
from unittest.mock import patch, MagicMock, Mock
import pytest

# Add app to path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services.ocr import (
    OCRResult,
    is_ocr_available,
    get_supported_languages,
)


class TestOCRResult:
    """Test OCRResult dataclass."""

    def test_create_result(self):
        """Test creating an OCR result."""
        result = OCRResult(
            text="Hello World",
            confidence=0.95,
            language="eng",
            method="tesseract",
            image_width=800,
            image_height=600
        )

        assert result.text == "Hello World"
        assert result.confidence == 0.95
        assert result.language == "eng"
        assert result.method == "tesseract"
        assert result.image_width == 800
        assert result.image_height == 600

    def test_default_dimensions(self):
        """Test default image dimensions."""
        result = OCRResult(
            text="Test",
            confidence=0.9,
            language="eng",
            method="tesseract"
        )

        assert result.image_width == 0
        assert result.image_height == 0

    def test_result_with_all_fields(self):
        """Test OCRResult with all fields."""
        result = OCRResult(
            text="Full test",
            confidence=0.85,
            language="deu",
            method="openai_vision",
            image_width=1920,
            image_height=1080
        )

        assert result.text == "Full test"
        assert result.confidence == 0.85
        assert result.language == "deu"
        assert result.method == "openai_vision"
        assert result.image_width == 1920
        assert result.image_height == 1080


class TestIsOCRAvailable:
    """Test OCR availability checking."""

    def test_is_ocr_available_returns_tuple(self):
        """Test that is_ocr_available returns a tuple."""
        result = is_ocr_available()

        assert isinstance(result, tuple)
        assert len(result) == 2
        assert isinstance(result[0], bool)
        assert isinstance(result[1], str)

    def test_availability_message_format(self):
        """Test the message format from is_ocr_available."""
        available, message = is_ocr_available()

        # Message should be descriptive
        assert len(message) > 0

        if available:
            # Should mention available methods
            assert "tesseract" in message.lower() or "openai" in message.lower()
        else:
            # Should indicate unavailability
            assert "no" in message.lower() or "not" in message.lower()


class TestGetSupportedLanguages:
    """Test supported languages function."""

    def test_returns_list(self):
        """Test that get_supported_languages returns a list."""
        languages = get_supported_languages()

        assert isinstance(languages, list)

    def test_english_always_available(self):
        """Test that English is always in the list."""
        languages = get_supported_languages()

        assert "eng" in languages

    def test_no_osd_in_list(self):
        """Test that 'osd' (orientation and script detection) is not in list."""
        languages = get_supported_languages()

        assert "osd" not in languages


class TestExtractTextTesseractMocked:
    """Test Tesseract OCR extraction with mocked dependencies."""

    def test_tesseract_not_available_raises(self):
        """Test that extraction raises when Tesseract unavailable."""
        from app.services.ocr import extract_text_tesseract, TESSERACT_AVAILABLE

        if not TESSERACT_AVAILABLE:
            with pytest.raises(RuntimeError) as exc_info:
                extract_text_tesseract(b"data")
            assert "not installed" in str(exc_info.value).lower()
        else:
            pytest.skip("Tesseract is available, skipping unavailable test")


class TestExtractTextOpenAIVisionMocked:
    """Test OpenAI Vision API extraction."""

    def test_openai_result_structure(self):
        """Test that OpenAI OCR results have correct structure."""
        result = OCRResult(
            text="Extracted by OpenAI",
            confidence=0.9,
            language="auto",
            method="openai_vision",
            image_width=1024,
            image_height=768
        )

        assert result.method == "openai_vision"
        assert result.confidence == 0.9
        assert result.language == "auto"


class TestExtractTextFromImageMocked:
    """Test the main extraction function with fallback."""

    @patch('app.services.ocr.TESSERACT_AVAILABLE', True)
    @patch('app.services.ocr.extract_text_tesseract')
    def test_default_uses_tesseract(self, mock_tesseract):
        """Test default uses Tesseract."""
        from app.services.ocr import extract_text_from_image

        mock_tesseract.return_value = OCRResult(
            text="Tesseract text",
            confidence=0.9,
            language="eng",
            method="tesseract"
        )

        result = extract_text_from_image(b"data")

        assert result.method == "tesseract"
        mock_tesseract.assert_called_once()

    @patch('app.services.ocr.extract_text_openai_vision')
    def test_prefer_openai_flag(self, mock_openai):
        """Test preferring OpenAI Vision."""
        from app.services.ocr import extract_text_from_image

        mock_openai.return_value = OCRResult(
            text="OpenAI text",
            confidence=0.9,
            language="auto",
            method="openai_vision"
        )

        result = extract_text_from_image(b"data", prefer_openai=True)

        assert result.method == "openai_vision"
        mock_openai.assert_called_once()

    @patch('app.services.ocr.TESSERACT_AVAILABLE', True)
    @patch('app.services.ocr.extract_text_tesseract')
    @patch('app.services.ocr.extract_text_openai_vision')
    def test_fallback_on_low_confidence(self, mock_openai, mock_tesseract):
        """Test fallback to OpenAI when Tesseract confidence is low."""
        from app.services.ocr import extract_text_from_image

        mock_tesseract.return_value = OCRResult(
            text="Low conf text",
            confidence=0.3,  # Below 0.4 threshold
            language="eng",
            method="tesseract"
        )
        mock_openai.return_value = OCRResult(
            text="Better text",
            confidence=0.9,
            language="auto",
            method="openai_vision"
        )

        result = extract_text_from_image(b"data")

        # Should try OpenAI due to low confidence
        mock_openai.assert_called()
        assert result.method == "openai_vision"

    @patch('app.services.ocr.TESSERACT_AVAILABLE', False)
    @patch('app.services.ocr.extract_text_openai_vision')
    def test_fallback_when_tesseract_unavailable(self, mock_openai):
        """Test fallback to OpenAI when Tesseract unavailable."""
        from app.services.ocr import extract_text_from_image

        mock_openai.return_value = OCRResult(
            text="Fallback text",
            confidence=0.9,
            language="auto",
            method="openai_vision"
        )

        result = extract_text_from_image(b"data")

        assert result.method == "openai_vision"
        mock_openai.assert_called()

    @patch('app.services.ocr.TESSERACT_AVAILABLE', True)
    @patch('app.services.ocr.extract_text_tesseract')
    def test_language_parameter_passed(self, mock_tesseract):
        """Test language parameter is passed to Tesseract."""
        from app.services.ocr import extract_text_from_image

        mock_tesseract.return_value = OCRResult(
            text="German text",
            confidence=0.9,
            language="deu",
            method="tesseract"
        )

        extract_text_from_image(b"data", language="deu")

        call_kwargs = mock_tesseract.call_args
        assert call_kwargs[1].get('language') == "deu" or 'deu' in str(call_kwargs)


class TestEdgeCases:
    """Test edge cases and error handling."""

    def test_ocr_result_empty_text(self):
        """Test OCRResult with empty text."""
        result = OCRResult(
            text="",
            confidence=0.0,
            language="eng",
            method="tesseract"
        )

        assert result.text == ""
        assert result.confidence == 0.0

    def test_ocr_result_unicode_text(self):
        """Test OCRResult with unicode text."""
        result = OCRResult(
            text="Hello 世界 🌍",
            confidence=0.85,
            language="chi_sim",
            method="tesseract"
        )

        assert "世界" in result.text
        assert "🌍" in result.text

    def test_ocr_result_multiline_text(self):
        """Test OCRResult with multiline text."""
        text = """Line 1
Line 2
Line 3"""
        result = OCRResult(
            text=text,
            confidence=0.9,
            language="eng",
            method="tesseract"
        )

        assert "\n" in result.text
        assert "Line 1" in result.text
        assert "Line 3" in result.text

    @patch('app.services.ocr.TESSERACT_AVAILABLE', False)
    @patch('app.services.ocr.extract_text_openai_vision')
    def test_all_methods_fail_raises(self, mock_openai):
        """Test that RuntimeError is raised when all methods fail."""
        from app.services.ocr import extract_text_from_image

        mock_openai.side_effect = Exception("OpenAI API error")

        with pytest.raises(RuntimeError) as exc_info:
            extract_text_from_image(b"data")

        assert "no ocr method" in str(exc_info.value).lower()


class TestPreprocessImage:
    """Test image preprocessing (functional tests only)."""

    def test_preprocess_function_exists(self):
        """Test that preprocess function is importable."""
        from app.services.ocr import _preprocess_image
        assert callable(_preprocess_image)

    def test_ocr_result_with_dimensions(self):
        """Test that OCR results can track image dimensions."""
        result = OCRResult(
            text="Preprocessed text",
            confidence=0.85,
            language="eng",
            method="tesseract",
            image_width=800,
            image_height=600
        )

        assert result.image_width == 800
        assert result.image_height == 600
