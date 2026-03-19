"""
Dynamic LLM client factory.
Supports OpenAI, Anthropic, Cohere, Google Gemini, Mistral, and self-hosted models (Ollama, vLLM).
"""
import json
import logging
import os
from typing import Optional, Dict, Any, List, AsyncGenerator
from openai import AsyncOpenAI

logger = logging.getLogger(__name__)

# Provider → base_url mapping (for OpenAI-compatible endpoints)
PROVIDER_ENDPOINTS = {
    "openai": "https://api.openai.com/v1",
    "anthropic": "https://api.anthropic.com/v1",
    "cohere": "https://api.cohere.com/compatibility/v1",
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai",
    "mistral": "https://api.mistral.ai/v1",
    "ollama": os.environ.get("OLLAMA_BASE_URL", "http://localhost:11434/v1"),
    "vllm": os.environ.get("VLLM_BASE_URL", "http://localhost:8000/v1"),
    "local": os.environ.get("LOCAL_LLM_URL", "http://localhost:8080/v1"),
}

# Default models for self-hosted providers
SELF_HOSTED_DEFAULT_MODELS = {
    "ollama": "llama3.2",
    "vllm": "meta-llama/Llama-2-7b-chat-hf",
    "local": "default",
}


def get_llm_client(
    provider: Optional[str] = None,
    api_key: Optional[str] = None,
    base_url: Optional[str] = None,
    fallback_client: Optional[AsyncOpenAI] = None,
) -> Optional[AsyncOpenAI]:
    """
    Build an AsyncOpenAI-compatible client for the given provider.
    Falls back to the default client if no override is provided.
    
    Args:
        provider: LLM provider name (openai, anthropic, ollama, vllm, etc.)
        api_key: API key for the provider (not required for local/ollama)
        base_url: Custom base URL (overrides default for provider)
        fallback_client: Client to use if provider config is incomplete
        
    Returns:
        AsyncOpenAI client configured for the provider
    """
    if not provider:
        return fallback_client

    # Self-hosted providers don't require API keys
    is_self_hosted = provider in ("ollama", "vllm", "local")
    
    if not is_self_hosted and not api_key:
        return fallback_client

    # Use custom base_url if provided, otherwise use default for provider
    endpoint = base_url or PROVIDER_ENDPOINTS.get(provider)
    if not endpoint:
        logger.warning(f"Unknown LLM provider: {provider}, falling back to default")
        return fallback_client

    # Self-hosted providers use a dummy API key if none provided
    effective_api_key = api_key or ("ollama" if is_self_hosted else "")

    if provider == "anthropic":
        return AsyncOpenAI(
            api_key=effective_api_key,
            base_url=endpoint,
            default_headers={"anthropic-version": "2023-06-01"},
        )

    # For self-hosted, we may need longer timeouts
    if is_self_hosted:
        return AsyncOpenAI(
            api_key=effective_api_key,
            base_url=endpoint,
            timeout=120.0,  # Longer timeout for local inference
        )

    return AsyncOpenAI(api_key=effective_api_key, base_url=endpoint)


def get_default_model_for_provider(provider: str) -> str:
    """Get the default model name for a provider."""
    defaults = {
        "openai": "gpt-4o-mini",
        "anthropic": "claude-3-5-haiku-20241022",
        "cohere": "command-r",
        "gemini": "gemini-1.5-flash",
        "mistral": "mistral-small-latest",
        **SELF_HOSTED_DEFAULT_MODELS,
    }
    return defaults.get(provider, "gpt-4o-mini")


async def llm_chat_completion(
    client: AsyncOpenAI,
    model: str,
    messages: List[Dict[str, Any]],
    temperature: float = 0.7,
    max_tokens: int = 2000,
) -> str:
    """
    Unified chat completion call that works across all supported providers
    via the OpenAI-compatible API. Returns only the text content.
    """
    response = await client.chat.completions.create(
        model=model,
        messages=messages,
        temperature=temperature,
        max_tokens=max_tokens,
    )
    return response.choices[0].message.content


async def llm_chat_completion_with_usage(
    client: AsyncOpenAI,
    model: str,
    messages: List[Dict[str, Any]],
    temperature: float = 0.7,
    max_tokens: int = 2000,
) -> Dict[str, Any]:
    """
    Same as llm_chat_completion but also returns token usage.
    """
    response = await client.chat.completions.create(
        model=model,
        messages=messages,
        temperature=temperature,
        max_tokens=max_tokens,
    )
    content = response.choices[0].message.content
    usage = {
        "input_tokens": getattr(response.usage, "prompt_tokens", 0) if response.usage else 0,
        "output_tokens": getattr(response.usage, "completion_tokens", 0) if response.usage else 0,
        "model": model,
    }
    return {"content": content, "usage": usage}


def _count_tokens_tiktoken(model: str, messages: List[Dict[str, Any]], content: str = "") -> tuple:
    """
    Count tokens using tiktoken (local, no API call).
    Returns (input_tokens, output_tokens).
    Falls back to character-based estimate if tiktoken fails.
    """
    try:
        import tiktoken
        try:
            enc = tiktoken.encoding_for_model(model)
        except Exception:
            enc = tiktoken.get_encoding("cl100k_base")

        input_tokens = 0
        for msg in messages:
            input_tokens += 4  # per-message overhead
            for key, val in msg.items():
                input_tokens += len(enc.encode(str(val)))
        input_tokens += 2  # reply priming

        output_tokens = len(enc.encode(content)) if content else 0
        return input_tokens, output_tokens
    except Exception:
        # Rough character-based fallback (~4 chars per token)
        input_text = " ".join(str(m.get("content", "")) for m in messages)
        return max(1, len(input_text) // 4), max(1, len(content) // 4) if content else 0


async def llm_chat_completion_stream(
    client: AsyncOpenAI,
    model: str,
    messages: List[Dict[str, Any]],
    temperature: float = 0.7,
    max_tokens: int = 2000,
) -> AsyncGenerator[str, None]:
    """
    Streaming chat completion that yields SSE-formatted chunks.
    Works across all supported providers via the OpenAI-compatible API.
    Token usage is counted locally via tiktoken (reliable in all event loop contexts).
    """
    full_content = ""
    try:
        stream = await client.chat.completions.create(
            model=model,
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            stream=True,
        )

        async for chunk in stream:
            if chunk.choices:
                delta = chunk.choices[0].delta
                if delta and delta.content:
                    full_content += delta.content
                    yield f"data: {json.dumps({'type': 'chunk', 'content': delta.content})}\n\n"

        # Count tokens locally after stream completes — avoids stream_options
        # usage chunk being silently dropped in uvicorn's event loop context.
        input_tokens, output_tokens = _count_tokens_tiktoken(model, messages, full_content)

        # Final done event with usage
        yield f"data: {json.dumps({'type': 'done', 'usage': {'input_tokens': input_tokens, 'output_tokens': output_tokens, 'model': model}, 'full_content': full_content})}\n\n"

    except Exception as e:
        logger.error(f"Streaming error: {e}")
        yield f"data: {json.dumps({'type': 'error', 'message': str(e)})}\n\n"


async def llm_chat_completion_with_tools(
    client: AsyncOpenAI,
    model: str,
    messages: List[Dict[str, Any]],
    tools: List[Dict[str, Any]],
    temperature: float = 0.3,
    max_tokens: int = 2048,
) -> Dict[str, Any]:
    """
    Chat completion with function/tool calling support.
    If the model returns tool_calls, the caller must execute them, append tool results
    to messages, and call again. This function returns the raw response.
    """
    response = await client.chat.completions.create(
        model=model,
        messages=messages,
        tools=tools,
        temperature=temperature,
        max_tokens=max_tokens,
    )
    msg = response.choices[0].message
    content = msg.content
    tool_calls = getattr(msg, "tool_calls", None) or []
    usage = {
        "input_tokens": getattr(response.usage, "prompt_tokens", 0) if response.usage else 0,
        "output_tokens": getattr(response.usage, "completion_tokens", 0) if response.usage else 0,
        "model": model,
    }
    return {
        "content": content or "",
        "tool_calls": tool_calls,
        "usage": usage,
    }
