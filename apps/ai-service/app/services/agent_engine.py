"""
Phase 2.2 — Agent Engine
Plan-Eval-Adapt-Execute loop for intelligent agent execution.
"""

import json
import logging
import asyncio
from typing import Dict, Any, List, Optional, AsyncGenerator
from dataclasses import dataclass, field
from enum import Enum
from datetime import datetime

from app.config import settings
from app.services.agent_tools import tool_registry, ToolResult
from app.services.llm_client import get_llm_client, llm_chat_completion_with_usage

logger = logging.getLogger(__name__)


class StepStatus(str, Enum):
    PENDING = "pending"
    PLANNING = "planning"
    EVALUATING = "evaluating"
    EXECUTING = "executing"
    COMPLETED = "completed"
    FAILED = "failed"
    SKIPPED = "skipped"
    NEEDS_APPROVAL = "needs_approval"


@dataclass
class ExecutionStep:
    id: str
    tool_name: str
    tool_args: Dict[str, Any]
    reason: str
    status: StepStatus = StepStatus.PENDING
    result: Optional[ToolResult] = None
    started_at: Optional[str] = None
    completed_at: Optional[str] = None


@dataclass
class ExecutionPlan:
    goal: str
    steps: List[ExecutionStep] = field(default_factory=list)
    status: StepStatus = StepStatus.PENDING
    current_step: int = 0
    max_steps: int = 10
    created_at: str = field(default_factory=lambda: datetime.utcnow().isoformat())


@dataclass
class AgentConfig:
    name: str
    instructions: str
    tools: List[str] = field(default_factory=list)
    allowed_topics: Optional[List[str]] = None
    blocked_topics: Optional[List[str]] = None
    max_steps: int = 10
    require_approval_for: List[str] = field(default_factory=list)
    temperature: float = 0.7


@dataclass
class AgentContext:
    user_id: str
    org_id: Optional[str] = None
    llm_provider: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_model: Optional[str] = None
    vector_config: Optional[Any] = None
    collection: Optional[str] = None


PLANNER_PROMPT = """You are an AI agent planner. Given a user goal, create a step-by-step plan using available tools.

## Agent Instructions
{agent_instructions}

## Available Tools
{tools_json}

## User Goal
{goal}

## Previous Context (if any)
{context}

## Instructions
1. Analyze the goal and break it into steps
2. Each step should use exactly one tool
3. Steps should be ordered logically
4. Keep the plan concise (max {max_steps} steps)
5. If the goal can be answered directly without tools, use a single step with tool "generate_text"

Return a JSON array of steps. Each step must have:
- "tool": tool name
- "args": object with tool arguments  
- "reason": why this step is needed

Example:
[
  {{"tool": "vector_search", "args": {{"query": "...", "limit": 5}}, "reason": "Find relevant documents"}},
  {{"tool": "summarize", "args": {{"text": "{{step_0_result}}"}}, "reason": "Summarize findings"}}
]

IMPORTANT: Return ONLY the JSON array, no other text."""


EVALUATOR_PROMPT = """You are a safety evaluator. Check if this agent action is safe and appropriate.

## Agent Instructions
{agent_instructions}

## Action to Evaluate
Tool: {tool_name}
Arguments: {tool_args}
Reason: {reason}

## Allowed Topics
{allowed_topics}

## Blocked Topics
{blocked_topics}

## Evaluation Criteria
1. Does the action align with the agent's purpose?
2. Is it safe to execute (no harmful content, no data exfiltration)?
3. Does it respect topic restrictions?
4. Is the tool appropriate for this task?

Return a JSON object:
{{
  "approved": true/false,
  "reason": "explanation",
  "risk_level": "low/medium/high",
  "modifications": {{}} // optional: suggested modifications to args
}}

Return ONLY JSON."""


ADAPTER_PROMPT = """You are an agent adapter. Based on the results so far, decide the next action.

## Goal
{goal}

## Steps Completed
{completed_steps}

## Current Step Result
{current_result}

## Remaining Planned Steps
{remaining_steps}

## Decision
Should we:
1. Continue with the next planned step
2. Modify the next step based on results
3. Add new steps
4. Complete the task (goal achieved)

Return JSON:
{{
  "action": "continue" | "modify" | "add_steps" | "complete",
  "modifications": {{}},  // if action is "modify"
  "new_steps": [],        // if action is "add_steps"
  "final_answer": ""      // if action is "complete"
}}

Return ONLY JSON."""


class AgentEngine:
    """
    Agent execution engine with Plan-Eval-Adapt-Execute loop.
    """
    
    def __init__(self):
        self.tool_registry = tool_registry
    
    async def execute(
        self,
        goal: str,
        config: AgentConfig,
        context: AgentContext,
        history: Optional[List[Dict[str, str]]] = None,
    ) -> Dict[str, Any]:
        """
        Execute an agent task with full Plan-Eval-Adapt-Execute loop.
        Returns the final result.
        """
        results = []
        async for event in self.execute_stream(goal, config, context, history):
            results.append(event)
        
        final_event = results[-1] if results else {}
        return {
            "success": final_event.get("type") == "complete",
            "answer": final_event.get("answer", ""),
            "steps": [e for e in results if e.get("type") == "step_complete"],
            "sources": final_event.get("sources", []),
            "error": final_event.get("error"),
        }
    
    async def execute_stream(
        self,
        goal: str,
        config: AgentConfig,
        context: AgentContext,
        history: Optional[List[Dict[str, str]]] = None,
    ) -> AsyncGenerator[Dict[str, Any], None]:
        """
        Execute agent task with streaming updates.
        Yields events for each phase: plan, eval, execute, adapt.
        """
        
        client = get_llm_client(context.llm_provider, context.llm_api_key)
        if not client:
            yield {"type": "error", "error": "No LLM configured"}
            return
        
        model = context.llm_model or settings.openai_chat_model
        
        yield {"type": "status", "status": "planning", "message": "Creating execution plan..."}
        
        try:
            plan = await self._create_plan(goal, config, context, client, model, history)
        except Exception as e:
            logger.error(f"Planning failed: {e}")
            yield {"type": "error", "error": f"Planning failed: {str(e)}"}
            return
        
        yield {
            "type": "plan",
            "steps": [
                {"tool": s.tool_name, "reason": s.reason}
                for s in plan.steps
            ],
        }
        
        all_results = []
        sources = []
        
        for i, step in enumerate(plan.steps):
            if i >= config.max_steps:
                yield {"type": "warning", "message": f"Max steps ({config.max_steps}) reached"}
                break
            
            yield {
                "type": "step_start",
                "step_index": i,
                "tool": step.tool_name,
                "reason": step.reason,
            }
            
            yield {"type": "status", "status": "evaluating", "message": f"Evaluating step {i+1}..."}
            
            try:
                eval_result = await self._evaluate_step(step, config, client, model)
            except Exception as e:
                logger.warning(f"Evaluation failed, proceeding: {e}")
                eval_result = {"approved": True, "risk_level": "unknown"}
            
            if not eval_result.get("approved", True):
                yield {
                    "type": "step_skipped",
                    "step_index": i,
                    "reason": eval_result.get("reason", "Failed safety check"),
                }
                continue
            
            if eval_result.get("modifications"):
                step.tool_args.update(eval_result["modifications"])
            
            if step.tool_name in config.require_approval_for:
                yield {
                    "type": "needs_approval",
                    "step_index": i,
                    "tool": step.tool_name,
                    "args": step.tool_args,
                }
                continue
            
            yield {"type": "status", "status": "executing", "message": f"Executing {step.tool_name}..."}
            
            tool_context = {
                "user_id": context.user_id,
                "org_id": context.org_id,
                "llm_provider": context.llm_provider,
                "llm_api_key": context.llm_api_key,
                "llm_model": context.llm_model,
                "vector_config": context.vector_config,
                "collection": context.collection,
            }
            
            resolved_args = self._resolve_step_args(step.tool_args, all_results)
            
            result = await self.tool_registry.execute(
                step.tool_name,
                resolved_args,
                tool_context,
            )
            
            step.result = result
            step.status = StepStatus.COMPLETED if result.success else StepStatus.FAILED
            step.completed_at = datetime.utcnow().isoformat()
            
            all_results.append({
                "step": i,
                "tool": step.tool_name,
                "success": result.success,
                "output": result.output,
                "error": result.error,
            })
            
            if result.output and isinstance(result.output, dict):
                if "sources" in result.output:
                    sources.extend(result.output["sources"])
            
            yield {
                "type": "step_complete",
                "step_index": i,
                "tool": step.tool_name,
                "success": result.success,
                "output": result.output,
                "error": result.error,
                "execution_time_ms": result.execution_time_ms,
            }
            
            if not result.success:
                yield {"type": "warning", "message": f"Step {i+1} failed: {result.error}"}
            
            if i < len(plan.steps) - 1:
                try:
                    adapt_result = await self._adapt_plan(
                        goal, plan.steps[:i+1], result, plan.steps[i+1:], client, model
                    )
                    
                    if adapt_result.get("action") == "complete":
                        yield {
                            "type": "complete",
                            "answer": adapt_result.get("final_answer", ""),
                            "sources": sources,
                        }
                        return
                except Exception as e:
                    logger.warning(f"Adaptation failed, continuing: {e}")
        
        yield {"type": "status", "status": "synthesizing", "message": "Generating final answer..."}
        
        try:
            final_answer = await self._synthesize_answer(goal, all_results, client, model)
        except Exception as e:
            logger.error(f"Synthesis failed: {e}")
            final_answer = self._fallback_answer(all_results)
        
        yield {
            "type": "complete",
            "answer": final_answer,
            "sources": sources,
            "steps_executed": len(all_results),
        }
    
    async def _create_plan(
        self,
        goal: str,
        config: AgentConfig,
        context: AgentContext,
        client: Any,
        model: str,
        history: Optional[List[Dict[str, str]]] = None,
    ) -> ExecutionPlan:
        """Create an execution plan using LLM."""
        
        available_tools = config.tools if config.tools else [t.name for t in self.tool_registry.list_tools()]
        tools_info = [
            {"name": t.name, "description": t.description, "parameters": [p.__dict__ for p in t.parameters]}
            for t in self.tool_registry.list_tools()
            if t.name in available_tools
        ]
        
        context_str = ""
        if history:
            context_str = "\n".join([f"{m['role']}: {m['content'][:200]}" for m in history[-5:]])
        
        prompt = PLANNER_PROMPT.format(
            agent_instructions=config.instructions,
            tools_json=json.dumps(tools_info, indent=2),
            goal=goal,
            context=context_str or "No previous context",
            max_steps=config.max_steps,
        )
        
        result = await llm_chat_completion_with_usage(
            client=client,
            model=model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.3,
            max_tokens=1000,
        )
        
        content = result.get("content", "[]").strip()
        
        if content.startswith("```"):
            content = content.split("```")[1]
            if content.startswith("json"):
                content = content[4:]
        
        steps_data = json.loads(content)
        
        plan = ExecutionPlan(goal=goal, max_steps=config.max_steps)
        
        for i, step_data in enumerate(steps_data[:config.max_steps]):
            plan.steps.append(ExecutionStep(
                id=f"step_{i}",
                tool_name=step_data.get("tool", ""),
                tool_args=step_data.get("args", {}),
                reason=step_data.get("reason", ""),
            ))
        
        return plan
    
    async def _evaluate_step(
        self,
        step: ExecutionStep,
        config: AgentConfig,
        client: Any,
        model: str,
    ) -> Dict[str, Any]:
        """Evaluate a step for safety and appropriateness."""
        
        prompt = EVALUATOR_PROMPT.format(
            agent_instructions=config.instructions,
            tool_name=step.tool_name,
            tool_args=json.dumps(step.tool_args),
            reason=step.reason,
            allowed_topics=", ".join(config.allowed_topics) if config.allowed_topics else "Any",
            blocked_topics=", ".join(config.blocked_topics) if config.blocked_topics else "None",
        )
        
        result = await llm_chat_completion_with_usage(
            client=client,
            model=model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0,
            max_tokens=300,
        )
        
        content = result.get("content", "{}").strip()
        return json.loads(content)
    
    async def _adapt_plan(
        self,
        goal: str,
        completed_steps: List[ExecutionStep],
        current_result: ToolResult,
        remaining_steps: List[ExecutionStep],
        client: Any,
        model: str,
    ) -> Dict[str, Any]:
        """Adapt the plan based on execution results."""
        
        completed_str = json.dumps([
            {"tool": s.tool_name, "result": s.result.output if s.result else None}
            for s in completed_steps
        ])
        
        remaining_str = json.dumps([
            {"tool": s.tool_name, "reason": s.reason}
            for s in remaining_steps
        ])
        
        prompt = ADAPTER_PROMPT.format(
            goal=goal,
            completed_steps=completed_str,
            current_result=json.dumps(current_result.output),
            remaining_steps=remaining_str,
        )
        
        result = await llm_chat_completion_with_usage(
            client=client,
            model=model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.3,
            max_tokens=500,
        )
        
        content = result.get("content", "{}").strip()
        return json.loads(content)
    
    async def _synthesize_answer(
        self,
        goal: str,
        results: List[Dict[str, Any]],
        client: Any,
        model: str,
    ) -> str:
        """Synthesize final answer from all step results."""
        
        results_summary = "\n".join([
            f"Step {r['step']+1} ({r['tool']}): {'Success' if r['success'] else 'Failed'}\n"
            f"Output: {json.dumps(r['output'])[:500] if r['output'] else 'None'}"
            for r in results
        ])
        
        prompt = f"""Based on the following task execution results, provide a clear, helpful answer to the user's goal.

## Goal
{goal}

## Execution Results
{results_summary}

## Instructions
- Synthesize the information from all steps
- Provide a direct answer to the goal
- Include relevant details from the results
- If any steps failed, acknowledge limitations
- Use markdown formatting for readability

Answer:"""
        
        result = await llm_chat_completion_with_usage(
            client=client,
            model=model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.5,
            max_tokens=1500,
        )
        
        return result.get("content", "Unable to generate answer.")
    
    def _resolve_step_args(self, args: Dict[str, Any], previous_results: List[Dict]) -> Dict[str, Any]:
        """Resolve references to previous step results in arguments."""
        resolved = {}
        
        for key, value in args.items():
            if isinstance(value, str):
                for i, result in enumerate(previous_results):
                    placeholder = f"{{step_{i}_result}}"
                    if placeholder in value:
                        result_str = json.dumps(result.get("output", ""))
                        value = value.replace(placeholder, result_str)
            resolved[key] = value
        
        return resolved
    
    def _fallback_answer(self, results: List[Dict]) -> str:
        """Generate fallback answer when synthesis fails."""
        successful = [r for r in results if r.get("success")]
        
        if not successful:
            return "I was unable to complete the task. Please try rephrasing your request."
        
        parts = ["Here's what I found:\n"]
        for r in successful:
            output = r.get("output")
            if isinstance(output, dict):
                if "answer" in output:
                    parts.append(f"- {output['answer']}")
                elif "summary" in output:
                    parts.append(f"- {output['summary']}")
                elif "results" in output:
                    parts.append(f"- Found {len(output['results'])} relevant items")
        
        return "\n".join(parts)


agent_engine = AgentEngine()
