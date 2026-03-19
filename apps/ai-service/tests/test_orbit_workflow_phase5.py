"""
Phase 5 Orbit workflow step tests: PostgreSQL, Redis.
Tests verify step handling; DB operations require real connections or mocks.
"""
import sys
from pathlib import Path
from unittest.mock import AsyncMock, patch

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
async def test_postgres_step_no_connection(app):
    """PostgreSQL step with no connection string returns placeholder."""
    payload = {
        **WORKFLOW_BASE,
        "steps": [
            {
                "type": "postgres",
                "label": "PostgreSQL",
                "config": {"connection_string": "", "operation": "query", "query": "SELECT 1"},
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
    assert step_outputs[0]["type"] == "postgres"
    assert "skipped" in step_outputs[0]["output"].lower() or "no connection" in step_outputs[0]["output"].lower()


@pytest.mark.asyncio
async def test_redis_step_mock(app):
    """Redis step: get returns mocked value."""
    mock_client = AsyncMock()
    mock_client.get = AsyncMock(return_value=b"mocked_value")
    mock_client.aclose = AsyncMock(return_value=None)

    with patch("redis.asyncio.from_url", return_value=mock_client):
        payload = {
            **WORKFLOW_BASE,
            "steps": [
                {
                    "type": "redis",
                    "label": "Redis",
                    "config": {
                        "connection_url": "redis://localhost:6379",
                        "operation": "get",
                        "key": "testkey",
                    },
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
    assert step_outputs[0]["type"] == "redis"
    assert "mocked_value" in step_outputs[0]["output"]
