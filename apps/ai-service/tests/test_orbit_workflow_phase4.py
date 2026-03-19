"""
Phase 4 Orbit workflow step tests: GraphQL.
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
async def test_graphql_step_no_url(app):
    """GraphQL step with no URL returns placeholder."""
    payload = {
        **WORKFLOW_BASE,
        "steps": [
            {"type": "graphql", "label": "GraphQL", "config": {"url": "", "query": "{}"}},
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
    assert step_outputs[0]["type"] == "graphql"
    assert "not sent" in step_outputs[0]["output"]


@pytest.mark.asyncio
async def test_graphql_step_with_url(app):
    """GraphQL step POSTs query + variables."""
    mock_resp = AsyncMock()
    mock_resp.status_code = 200
    mock_resp.text = '{"data":{"user":{"name":"Alice"}}}'

    mock_client = AsyncMock()
    mock_client.post = AsyncMock(return_value=mock_resp)
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)

    with patch("httpx.AsyncClient", return_value=mock_client):
        payload = {
            **WORKFLOW_BASE,
            "steps": [
                {
                    "type": "graphql",
                    "label": "GraphQL",
                    "config": {
                        "url": "https://api.example.com/graphql",
                        "query": "query { user(id: 1) { name } }",
                        "variables": "{}",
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
    mock_client.post.assert_called_once()
    data = r.json()
    step_outputs = data.get("step_outputs", [])
    assert len(step_outputs) == 1
    assert step_outputs[0]["type"] == "graphql"
    assert "200" in step_outputs[0]["output"]
    assert "Alice" in step_outputs[0]["output"]
