"""
Phase 1 Orbit workflow step tests: set, wait, switch, merge.
These steps do not require LLM, Qdrant, or external API callbacks.
"""
import sys
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

# Minimal config for workflow run (steps tested don't use LLM/Qdrant)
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
async def test_set_step(app):
    """Set step: interpolate fields and return JSON object."""
    payload = {
        **WORKFLOW_BASE,
        "steps": [
            {"type": "set", "label": "Set fields", "config": {"fields": '{"greeting": "{{input}}", "fixed": "world"}'}},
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
    assert step_outputs[0]["type"] == "set"
    out = step_outputs[0]["output"]
    assert "hello" in out
    assert "world" in out


@pytest.mark.asyncio
async def test_wait_step(app):
    """Wait step: delay then pass through previous output."""
    payload = {
        **WORKFLOW_BASE,
        "steps": [
            {"type": "set", "label": "Set", "config": {"fields": '{"x": 1}'}},
            {"type": "wait", "label": "Wait", "config": {"duration_ms": "50"}},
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
    assert step_outputs[1]["type"] == "wait"
    assert "1" in step_outputs[1]["output"] or "x" in step_outputs[1]["output"]


@pytest.mark.asyncio
async def test_switch_step(app):
    """Switch step: evaluate rules, output branch 1, 2, or default."""
    payload = {
        **WORKFLOW_BASE,
        "steps": [
            {"type": "set", "label": "Set", "config": {"fields": '{"ok": true}'}},
            {
                "type": "switch",
                "label": "Switch",
                "config": {
                    "rule1_expression": "true",
                    "rule2_expression": "false",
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
    assert step_outputs[1]["type"] == "switch"
    assert step_outputs[1]["output"] == "1"


@pytest.mark.asyncio
async def test_switch_default_branch(app):
    """Switch with both rules false outputs default."""
    payload = {
        **WORKFLOW_BASE,
        "steps": [
            {
                "type": "switch",
                "label": "Switch",
                "config": {
                    "rule1_expression": "",
                    "rule2_expression": "",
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
    assert step_outputs[0]["output"] == "default"


@pytest.mark.asyncio
async def test_merge_step_append(app):
    """Merge step: combine two inputs (append arrays)."""
    payload = {
        **WORKFLOW_BASE,
        "steps": [
            {"type": "set", "label": "A", "config": {"fields": '{"a": 1}'}},
            {"type": "set", "label": "B", "config": {"fields": '{"b": 2}'}},
            {
                "type": "merge",
                "label": "Merge",
                "config": {
                    "mode": "merge",
                    "input_a": "{{steps.0.output}}",
                    "input_b": "{{steps.1.output}}",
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
    assert len(step_outputs) == 3
    assert step_outputs[2]["type"] == "merge"
    out = step_outputs[2]["output"]
    assert "a" in out or "1" in out
    assert "b" in out or "2" in out


@pytest.mark.asyncio
async def test_label_based_variable_interpolation(app):
    """Label-based {{steps.LabelSlug.output}} resolves by step label."""
    payload = {
        **WORKFLOW_BASE,
        "steps": [
            {"type": "set", "label": "First Step", "config": {"fields": '{"value": "from_first"}'}},
            {
                "type": "set",
                "label": "Second",
                "config": {"fields": '{"passed": "{{steps.First_Step.output}}", "input": "{{input}}"}'},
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
    out = step_outputs[1]["output"]
    assert "from_first" in out
    assert "hello" in out  # from {{input}}


@pytest.mark.asyncio
async def test_unknown_step_type_returns_error_message(app):
    """Unknown step type should not crash; returns placeholder output."""
    payload = {
        **WORKFLOW_BASE,
        "steps": [
            {"type": "unknown_type_xyz", "label": "Unknown", "config": {}},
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
    assert "Unknown step type" in step_outputs[0]["output"]
