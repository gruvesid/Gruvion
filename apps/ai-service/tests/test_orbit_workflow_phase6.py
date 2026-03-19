"""
Phase 6 Orbit workflow step tests: Embeddings, Text Moderation.
"""
import json
import sys
from pathlib import Path
from unittest.mock import patch

import pytest
from httpx import ASGITransport, AsyncClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

WORKFLOW_BASE = {
    "trigger_input": "hello",
    "collection_name": "test_collection",
    "llm_provider": "openai",
    "llm_api_key": "sk-test-dummy",
    "llm_model": "gpt-4",
}


@pytest.fixture
def app():
    from app.main import app
    return app


@pytest.mark.asyncio
async def test_embeddings_step_mock(app):
    """Embeddings step: generates vectors for input text."""
    with patch("app.services.vectorstore._openai_embed_batch") as mock_embed:
        mock_embed.side_effect = lambda texts, **kw: [[0.1] * 1536 for _ in texts]
        payload = {
            **WORKFLOW_BASE,
            "steps": [
                {
                    "type": "embeddings",
                    "label": "Embed",
                    "config": {"input": "hello world"},
                },
            ],
        }
        async with AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            r = await client.post("/orbit/workflow/run", json=payload)
    assert r.status_code == 200
    data = r.json()
    step_outputs = data.get("step_outputs", [])
    assert len(step_outputs) == 1
    assert step_outputs[0]["type"] == "embeddings"
    vectors = json.loads(step_outputs[0]["output"])
    assert isinstance(vectors, list)
    assert len(vectors) == 1
    assert len(vectors[0]) == 1536


@pytest.mark.asyncio
async def test_text_moderation_step_mock(app):
    """Text Moderation step: returns flagged and category scores."""
    class FakeScores:
        def model_dump(self):
            return {"hate": 0.0, "violence": 0.0}

    mock_result = type("R", (), {
        "flagged": False,
        "category_scores": FakeScores(),
    })()

    with patch("openai.OpenAI") as MockOpenAI:
        mock_client = MockOpenAI.return_value
        mock_client.moderations.create.return_value = type("Mod", (), {
            "results": [mock_result],
        })()
        payload = {
            **WORKFLOW_BASE,
            "steps": [
                {
                    "type": "text_moderation",
                    "label": "Moderate",
                    "config": {"input": "hello"},
                },
            ],
        }
        async with AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            r = await client.post("/orbit/workflow/run", json=payload)
    assert r.status_code == 200
    data = r.json()
    step_outputs = data.get("step_outputs", [])
    assert len(step_outputs) == 1
    assert step_outputs[0]["type"] == "text_moderation"
    out = json.loads(step_outputs[0]["output"])
    assert "flagged" in out
    assert out["flagged"] is False


@pytest.mark.asyncio
async def test_embeddings_step_no_input(app):
    """Embeddings step with empty/whitespace input returns placeholder."""
    payload = {
        **WORKFLOW_BASE,
        "steps": [
            {"type": "embeddings", "label": "Embed", "config": {"input": "   "}},
        ],
    }
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        r = await client.post("/orbit/workflow/run", json=payload)
    assert r.status_code == 200
    data = r.json()
    step_outputs = data.get("step_outputs", [])
    assert len(step_outputs) == 1
    assert "skipped" in step_outputs[0]["output"].lower()
