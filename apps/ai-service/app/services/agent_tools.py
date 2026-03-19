"""
Phase 2.2 — Agent Tools Registry
Built-in tools for agent execution: search, RAG, summarize, HTTP, and more.
"""

import json
import logging
import httpx
from typing import Dict, Any, List, Optional, Callable, Awaitable
from dataclasses import dataclass, field
from enum import Enum

from app.config import settings
from app.services.vectorstore import get_store_for_request
from app.services.llm_client import get_llm_client, llm_chat_completion_with_usage

logger = logging.getLogger(__name__)


class ToolCategory(str, Enum):
    SEARCH = "search"
    RAG = "rag"
    TRANSFORM = "transform"
    HTTP = "http"
    UTILITY = "utility"


@dataclass
class ToolParameter:
    name: str
    type: str
    description: str
    required: bool = True
    default: Any = None
    enum: Optional[List[str]] = None


@dataclass
class ToolDefinition:
    name: str
    description: str
    category: ToolCategory
    parameters: List[ToolParameter] = field(default_factory=list)
    requires_approval: bool = False
    max_execution_time: int = 30


@dataclass
class ToolResult:
    success: bool
    output: Any
    error: Optional[str] = None
    execution_time_ms: Optional[int] = None
    tokens_used: Optional[int] = None


ToolExecutor = Callable[[Dict[str, Any], Dict[str, Any]], Awaitable[ToolResult]]


class ToolRegistry:
    """Registry of available tools for agent execution."""
    
    def __init__(self):
        self._tools: Dict[str, ToolDefinition] = {}
        self._executors: Dict[str, ToolExecutor] = {}
        self._register_builtin_tools()
    
    def register(self, definition: ToolDefinition, executor: ToolExecutor) -> None:
        """Register a tool with its definition and executor."""
        self._tools[definition.name] = definition
        self._executors[definition.name] = executor
    
    def get_tool(self, name: str) -> Optional[ToolDefinition]:
        """Get a tool definition by name."""
        return self._tools.get(name)
    
    def list_tools(self, category: Optional[ToolCategory] = None) -> List[ToolDefinition]:
        """List all available tools, optionally filtered by category."""
        tools = list(self._tools.values())
        if category:
            tools = [t for t in tools if t.category == category]
        return tools
    
    async def execute(
        self,
        tool_name: str,
        args: Dict[str, Any],
        context: Dict[str, Any],
    ) -> ToolResult:
        """Execute a tool with arguments and context."""
        executor = self._executors.get(tool_name)
        if not executor:
            return ToolResult(
                success=False,
                output=None,
                error=f"Unknown tool: {tool_name}",
            )
        
        try:
            import time
            start = time.time()
            result = await executor(args, context)
            result.execution_time_ms = int((time.time() - start) * 1000)
            return result
        except Exception as e:
            logger.error(f"Tool execution error ({tool_name}): {e}")
            return ToolResult(
                success=False,
                output=None,
                error=str(e),
            )
    
    def get_tools_schema(self) -> List[Dict[str, Any]]:
        """Get OpenAI-compatible tool schemas for LLM."""
        schemas = []
        for tool in self._tools.values():
            properties = {}
            required = []
            
            for param in tool.parameters:
                prop = {
                    "type": param.type,
                    "description": param.description,
                }
                if param.enum:
                    prop["enum"] = param.enum
                properties[param.name] = prop
                
                if param.required:
                    required.append(param.name)
            
            schemas.append({
                "type": "function",
                "function": {
                    "name": tool.name,
                    "description": tool.description,
                    "parameters": {
                        "type": "object",
                        "properties": properties,
                        "required": required,
                    },
                },
            })
        
        return schemas
    
    def _register_builtin_tools(self) -> None:
        """Register all built-in tools."""
        
        self.register(
            ToolDefinition(
                name="vector_search",
                description="Search the knowledge base for relevant documents and information",
                category=ToolCategory.SEARCH,
                parameters=[
                    ToolParameter("query", "string", "The search query"),
                    ToolParameter("limit", "integer", "Maximum results (default 5)", required=False, default=5),
                    ToolParameter("source_type", "string", "Filter by source type", required=False),
                ],
            ),
            self._execute_vector_search,
        )
        
        self.register(
            ToolDefinition(
                name="ask_knowledge_base",
                description="Ask a question and get an AI-generated answer based on the knowledge base (RAG)",
                category=ToolCategory.RAG,
                parameters=[
                    ToolParameter("question", "string", "The question to answer"),
                    ToolParameter("include_sources", "boolean", "Include source citations", required=False, default=True),
                ],
            ),
            self._execute_ask_kb,
        )
        
        self.register(
            ToolDefinition(
                name="summarize",
                description="Summarize a piece of text",
                category=ToolCategory.TRANSFORM,
                parameters=[
                    ToolParameter("text", "string", "The text to summarize"),
                    ToolParameter("max_length", "integer", "Maximum summary length in words", required=False, default=100),
                    ToolParameter("style", "string", "Summary style", required=False, enum=["brief", "detailed", "bullet_points"]),
                ],
            ),
            self._execute_summarize,
        )
        
        self.register(
            ToolDefinition(
                name="extract_entities",
                description="Extract named entities (people, organizations, dates, etc.) from text",
                category=ToolCategory.TRANSFORM,
                parameters=[
                    ToolParameter("text", "string", "The text to analyze"),
                    ToolParameter("entity_types", "string", "Comma-separated entity types to extract", required=False),
                ],
            ),
            self._execute_extract_entities,
        )
        
        self.register(
            ToolDefinition(
                name="http_request",
                description="Make an HTTP request to an external API",
                category=ToolCategory.HTTP,
                requires_approval=True,
                parameters=[
                    ToolParameter("url", "string", "The URL to request"),
                    ToolParameter("method", "string", "HTTP method", enum=["GET", "POST", "PUT", "DELETE"]),
                    ToolParameter("headers", "string", "JSON string of headers", required=False),
                    ToolParameter("body", "string", "Request body (for POST/PUT)", required=False),
                ],
            ),
            self._execute_http_request,
        )
        
        self.register(
            ToolDefinition(
                name="json_transform",
                description="Transform JSON data using a JSONPath expression or extract specific fields",
                category=ToolCategory.UTILITY,
                parameters=[
                    ToolParameter("data", "string", "JSON data as string"),
                    ToolParameter("path", "string", "JSONPath expression or dot-notation path"),
                ],
            ),
            self._execute_json_transform,
        )
        
        self.register(
            ToolDefinition(
                name="generate_text",
                description="Generate text using the LLM with a custom prompt",
                category=ToolCategory.TRANSFORM,
                parameters=[
                    ToolParameter("prompt", "string", "The prompt for text generation"),
                    ToolParameter("max_tokens", "integer", "Maximum tokens to generate", required=False, default=500),
                ],
            ),
            self._execute_generate_text,
        )
    
    async def _execute_vector_search(self, args: Dict[str, Any], context: Dict[str, Any]) -> ToolResult:
        """Execute vector search tool."""
        query = args.get("query", "")
        limit = args.get("limit", 5)
        source_type = args.get("source_type")
        
        if not query:
            return ToolResult(success=False, output=None, error="Query is required")
        
        try:
            store = get_store_for_request(context.get("vector_config"))
            collection = context.get("collection") or f"orbit_{context.get('user_id', '').replace('-', '')}"
            
            results = store.search(
                collection_name=collection,
                query=query,
                k=min(limit, 20),
            )
            
            if source_type:
                results = [r for r in results if r.get("metadata", {}).get("source_type") == source_type]
            
            formatted = [
                {
                    "content": r.get("text", "")[:500],
                    "source": r.get("metadata", {}).get("name", "Unknown"),
                    "source_type": r.get("metadata", {}).get("source_type", "unknown"),
                    "score": r.get("score", 0),
                }
                for r in results
            ]
            
            return ToolResult(
                success=True,
                output={"results": formatted, "total": len(formatted)},
            )
        except Exception as e:
            return ToolResult(success=False, output=None, error=str(e))
    
    async def _execute_ask_kb(self, args: Dict[str, Any], context: Dict[str, Any]) -> ToolResult:
        """Execute RAG question answering."""
        question = args.get("question", "")
        include_sources = args.get("include_sources", True)
        
        if not question:
            return ToolResult(success=False, output=None, error="Question is required")
        
        try:
            from app.services.rag import rag_service
            
            result = await rag_service.chat(
                org_id=context.get("org_id", ""),
                message=question,
                history=[],
                llm_provider=context.get("llm_provider"),
                llm_api_key=context.get("llm_api_key"),
                llm_model=context.get("llm_model"),
                vector_config=context.get("vector_config"),
                include_follow_ups=False,
            )
            
            output = {"answer": result.get("response", "")}
            if include_sources:
                output["sources"] = result.get("sources", [])
            
            return ToolResult(
                success=True,
                output=output,
                tokens_used=result.get("usage", {}).get("total_tokens"),
            )
        except Exception as e:
            return ToolResult(success=False, output=None, error=str(e))
    
    async def _execute_summarize(self, args: Dict[str, Any], context: Dict[str, Any]) -> ToolResult:
        """Summarize text using LLM."""
        text = args.get("text", "")
        max_length = args.get("max_length", 100)
        style = args.get("style", "brief")
        
        if not text:
            return ToolResult(success=False, output=None, error="Text is required")
        
        style_instructions = {
            "brief": "Provide a very concise summary in 1-2 sentences.",
            "detailed": "Provide a comprehensive summary covering all main points.",
            "bullet_points": "Summarize as a list of bullet points.",
        }
        
        prompt = f"""Summarize the following text. {style_instructions.get(style, '')}
Keep the summary under {max_length} words.

Text:
{text[:5000]}

Summary:"""
        
        try:
            client = get_llm_client(
                context.get("llm_provider"),
                context.get("llm_api_key"),
            )
            
            if not client:
                return ToolResult(success=False, output=None, error="No LLM configured")
            
            result = await llm_chat_completion_with_usage(
                client=client,
                model=context.get("llm_model") or settings.openai_chat_model,
                messages=[{"role": "user", "content": prompt}],
                temperature=0.3,
                max_tokens=max_length * 2,
            )
            
            return ToolResult(
                success=True,
                output={"summary": result.get("content", "")},
                tokens_used=result.get("usage", {}).get("total_tokens"),
            )
        except Exception as e:
            return ToolResult(success=False, output=None, error=str(e))
    
    async def _execute_extract_entities(self, args: Dict[str, Any], context: Dict[str, Any]) -> ToolResult:
        """Extract named entities from text."""
        text = args.get("text", "")
        entity_types = args.get("entity_types", "person,organization,location,date")
        
        if not text:
            return ToolResult(success=False, output=None, error="Text is required")
        
        prompt = f"""Extract named entities from the following text.
Return a JSON object with entity types as keys and arrays of entities as values.
Entity types to extract: {entity_types}

Text:
{text[:3000]}

Return ONLY valid JSON, nothing else."""
        
        try:
            client = get_llm_client(
                context.get("llm_provider"),
                context.get("llm_api_key"),
            )
            
            if not client:
                return ToolResult(success=False, output=None, error="No LLM configured")
            
            result = await llm_chat_completion_with_usage(
                client=client,
                model=context.get("llm_model") or settings.openai_chat_model,
                messages=[{"role": "user", "content": prompt}],
                temperature=0,
                max_tokens=500,
            )
            
            content = result.get("content", "{}")
            try:
                entities = json.loads(content)
            except json.JSONDecodeError:
                entities = {"raw": content}
            
            return ToolResult(
                success=True,
                output={"entities": entities},
                tokens_used=result.get("usage", {}).get("total_tokens"),
            )
        except Exception as e:
            return ToolResult(success=False, output=None, error=str(e))
    
    async def _execute_http_request(self, args: Dict[str, Any], context: Dict[str, Any]) -> ToolResult:
        """Make an HTTP request."""
        url = args.get("url", "")
        method = args.get("method", "GET")
        headers_str = args.get("headers", "{}")
        body = args.get("body")
        
        if not url:
            return ToolResult(success=False, output=None, error="URL is required")
        
        try:
            headers = json.loads(headers_str) if headers_str else {}
        except json.JSONDecodeError:
            headers = {}
        
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                response = await client.request(
                    method=method,
                    url=url,
                    headers=headers,
                    content=body if body else None,
                )
                
                try:
                    response_data = response.json()
                except:
                    response_data = response.text
                
                return ToolResult(
                    success=response.is_success,
                    output={
                        "status_code": response.status_code,
                        "headers": dict(response.headers),
                        "body": response_data,
                    },
                    error=None if response.is_success else f"HTTP {response.status_code}",
                )
        except Exception as e:
            return ToolResult(success=False, output=None, error=str(e))
    
    async def _execute_json_transform(self, args: Dict[str, Any], context: Dict[str, Any]) -> ToolResult:
        """Transform JSON data."""
        data_str = args.get("data", "{}")
        path = args.get("path", "")
        
        try:
            data = json.loads(data_str)
        except json.JSONDecodeError:
            return ToolResult(success=False, output=None, error="Invalid JSON data")
        
        if not path:
            return ToolResult(success=True, output=data)
        
        try:
            parts = path.replace("[", ".").replace("]", "").split(".")
            result = data
            for part in parts:
                if not part:
                    continue
                if isinstance(result, dict):
                    result = result.get(part)
                elif isinstance(result, list) and part.isdigit():
                    result = result[int(part)]
                else:
                    result = None
                    break
            
            return ToolResult(success=True, output=result)
        except Exception as e:
            return ToolResult(success=False, output=None, error=str(e))
    
    async def _execute_generate_text(self, args: Dict[str, Any], context: Dict[str, Any]) -> ToolResult:
        """Generate text using LLM."""
        prompt = args.get("prompt", "")
        max_tokens = args.get("max_tokens", 500)
        
        if not prompt:
            return ToolResult(success=False, output=None, error="Prompt is required")
        
        try:
            client = get_llm_client(
                context.get("llm_provider"),
                context.get("llm_api_key"),
            )
            
            if not client:
                return ToolResult(success=False, output=None, error="No LLM configured")
            
            result = await llm_chat_completion_with_usage(
                client=client,
                model=context.get("llm_model") or settings.openai_chat_model,
                messages=[{"role": "user", "content": prompt}],
                temperature=0.7,
                max_tokens=max_tokens,
            )
            
            return ToolResult(
                success=True,
                output={"text": result.get("content", "")},
                tokens_used=result.get("usage", {}).get("total_tokens"),
            )
        except Exception as e:
            return ToolResult(success=False, output=None, error=str(e))


tool_registry = ToolRegistry()
