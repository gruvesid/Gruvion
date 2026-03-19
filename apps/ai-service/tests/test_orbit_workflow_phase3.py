"""
Phase 3 Orbit workflow step tests: sort, rename_keys, remove_duplicates, aggregate.
Data & logic nodes; no LLM, Qdrant, or external APIs.
"""
import json
import sys
from pathlib import Path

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
async def test_sort_step(app):
    """Sort step: sort array by field."""
    arr = [{"name": "c"}, {"name": "a"}, {"name": "b"}]
    payload = {
        **WORKFLOW_BASE,
        "steps": [
            {"type": "set", "label": "Set", "config": {"fields": json.dumps({"arr": arr})}},
            {
                "type": "sort",
                "label": "Sort",
                "config": {
                    "array_expression": "{{steps.0.output}}",
                    "path": "arr",
                    "field": "name",
                    "direction": "asc",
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
    assert len(step_outputs) == 2
    assert step_outputs[1]["type"] == "sort"
    out = json.loads(step_outputs[1]["output"])
    assert [x["name"] for x in out] == ["a", "b", "c"]


@pytest.mark.asyncio
async def test_rename_keys_step(app):
    """Rename Keys step: map object keys."""
    payload = {
        **WORKFLOW_BASE,
        "steps": [
            {"type": "set", "label": "Set", "config": {"fields": '{"oldName": "value", "id": 1}'}},
            {
                "type": "rename_keys",
                "label": "Rename",
                "config": {
                    "input": "{{steps.0.output}}",
                    "mappings": '{"oldName": "newName", "id": "identifier"}',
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
    assert len(step_outputs) == 2
    assert step_outputs[1]["type"] == "rename_keys"
    out = json.loads(step_outputs[1]["output"])
    assert "newName" in out
    assert "identifier" in out
    assert out["newName"] == "value"
    assert out["identifier"] == 1


@pytest.mark.asyncio
async def test_remove_duplicates_step(app):
    """Remove Duplicates step: dedupe by key field."""
    arr = [{"id": 1, "x": 10}, {"id": 2, "x": 20}, {"id": 1, "x": 30}]
    payload = {
        **WORKFLOW_BASE,
        "steps": [
            {"type": "set", "label": "Set", "config": {"fields": json.dumps({"arr": arr})}},
            {
                "type": "remove_duplicates",
                "label": "Dedupe",
                "config": {
                    "input": "{{steps.0.output}}",
                    "path": "arr",
                    "key_field": "id",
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
    assert len(step_outputs) == 2
    assert step_outputs[1]["type"] == "remove_duplicates"
    out = json.loads(step_outputs[1]["output"])
    assert len(out) == 2
    ids = [x["id"] for x in out]
    assert 1 in ids and 2 in ids


@pytest.mark.asyncio
async def test_aggregate_step(app):
    """Aggregate step: group by field, sum and count."""
    arr = [
        {"cat": "a", "amt": 10},
        {"cat": "a", "amt": 20},
        {"cat": "b", "amt": 5},
    ]
    payload = {
        **WORKFLOW_BASE,
        "steps": [
            {"type": "set", "label": "Set", "config": {"fields": json.dumps({"items": arr})}},
            {
                "type": "aggregate",
                "label": "Aggregate",
                "config": {
                    "input": "{{steps.0.output}}",
                    "path": "items",
                    "group_by": "cat",
                    "aggregations": json.dumps([
                        {"op": "count", "as": "n"},
                        {"op": "sum", "field": "amt", "as": "total"},
                    ]),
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
    assert len(step_outputs) == 2
    assert step_outputs[1]["type"] == "aggregate"
    out = json.loads(step_outputs[1]["output"])
    assert len(out) == 2
    by_cat = {r["cat"]: r for r in out}
    assert by_cat["a"]["n"] == 2
    assert by_cat["a"]["total"] == 30
    assert by_cat["b"]["n"] == 1
    assert by_cat["b"]["total"] == 5
