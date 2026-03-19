import json
import logging
import re
from typing import List, Dict, Any, Optional, AsyncGenerator, Tuple
from openai import AsyncOpenAI

from app.config import settings
from app.services.vectorstore import vector_store, get_store_for_request
from app.services.document_store import document_store
from app.services.llm_client import get_llm_client, llm_chat_completion_with_usage, llm_chat_completion_stream
from app.adapters import get_adapter, BaseCRMAdapter

logger = logging.getLogger(__name__)


def extract_citations(text: str, sources: List[Dict]) -> Tuple[str, List[Dict]]:
    """
    Extract citations from LLM output and map to source metadata.
    Citations are in format [Source N] or [N] where N is 1-indexed.
    Returns cleaned text and list of cited sources with positions.
    """
    citation_pattern = r'\[(?:Source\s*)?(\d+)\]'
    citations = []
    cited_indices = set()
    
    for match in re.finditer(citation_pattern, text, re.IGNORECASE):
        source_idx = int(match.group(1)) - 1
        if 0 <= source_idx < len(sources):
            cited_indices.add(source_idx)
            citations.append({
                "index": source_idx + 1,
                "position": match.start(),
                "source": sources[source_idx],
            })
    
    cited_sources = [
        {**sources[i], "citation_index": i + 1}
        for i in sorted(cited_indices)
    ]
    
    return text, cited_sources


def merge_adjacent_chunks(results: List[Dict], max_gap: int = 2) -> List[Dict]:
    """
    Merge adjacent chunks from the same document to provide better context.
    Adjacent means chunk indices differ by at most max_gap.
    """
    if not results:
        return results
    
    by_source = {}
    for r in results:
        meta = r.get("metadata", {})
        source_id = meta.get("source_id") or meta.get("document_id") or meta.get("name", "")
        if source_id not in by_source:
            by_source[source_id] = []
        by_source[source_id].append(r)
    
    merged = []
    for source_id, chunks in by_source.items():
        chunks.sort(key=lambda x: x.get("metadata", {}).get("chunk_index", 0))
        
        if len(chunks) == 1:
            merged.append(chunks[0])
            continue
        
        current_group = [chunks[0]]
        for chunk in chunks[1:]:
            prev_idx = current_group[-1].get("metadata", {}).get("chunk_index", 0)
            curr_idx = chunk.get("metadata", {}).get("chunk_index", 0)
            
            if curr_idx - prev_idx <= max_gap:
                current_group.append(chunk)
            else:
                merged.append(_merge_chunk_group(current_group))
                current_group = [chunk]
        
        if current_group:
            merged.append(_merge_chunk_group(current_group))
    
    merged.sort(key=lambda x: x.get("score", 0), reverse=True)
    return merged


def _merge_chunk_group(chunks: List[Dict]) -> Dict:
    """Merge a group of adjacent chunks into one."""
    if len(chunks) == 1:
        return chunks[0]
    
    texts = [c.get("text", "") for c in chunks]
    merged_text = "\n".join(texts)
    
    first_meta = chunks[0].get("metadata", {}).copy()
    first_meta["merged_chunks"] = len(chunks)
    first_meta["chunk_range"] = f"{chunks[0].get('metadata', {}).get('chunk_index', 0)}-{chunks[-1].get('metadata', {}).get('chunk_index', 0)}"
    
    avg_score = sum(c.get("score", 0) for c in chunks) / len(chunks)
    
    return {
        "text": merged_text,
        "metadata": first_meta,
        "score": avg_score,
    }


def deduplicate_results(results: List[Dict], similarity_threshold: float = 0.9) -> List[Dict]:
    """
    Remove near-duplicate results based on text similarity.
    Uses simple overlap ratio for speed.
    """
    if not results:
        return results
    
    seen_texts = []
    deduped = []
    
    for r in results:
        text = r.get("text", "").strip().lower()
        is_dup = False
        
        for seen in seen_texts:
            overlap = _text_overlap(text, seen)
            if overlap > similarity_threshold:
                is_dup = True
                break
        
        if not is_dup:
            deduped.append(r)
            seen_texts.append(text)
    
    return deduped


def _text_overlap(text1: str, text2: str) -> float:
    """Calculate simple text overlap ratio."""
    if not text1 or not text2:
        return 0.0
    
    words1 = set(text1.split())
    words2 = set(text2.split())
    
    if not words1 or not words2:
        return 0.0
    
    intersection = len(words1 & words2)
    union = len(words1 | words2)
    
    return intersection / union if union > 0 else 0.0

BASE_SYSTEM_PROMPT = """You are an expert Salesforce migration assistant.
You help users migrate from Salesforce to {target_crm}.

## Your Capabilities
1. Analyze Salesforce metadata (Objects, Fields, Apex, Triggers, Flows)
2. Provide target CRM equivalents and mappings
3. Convert code when the target CRM supports it
4. Generate migration plans
5. Answer questions about both platforms

{crm_specific_prompt}

## Response Guidelines
- Use the target CRM's terminology
- Provide specific object/field mappings
- Explain automation alternatives
- Include code examples if applicable
- Be specific and reference the user's actual metadata when available
- Use markdown formatting for readability
- **IMPORTANT**: When referencing information from the provided context, cite sources using [Source N] format where N corresponds to the source number
- For example: "The Account object maps to the account table in Dynamics [Source 1]"
"""


FOLLOW_UP_PROMPT = """Based on the conversation so far, suggest 2-3 follow-up questions the user might want to ask next.
These should be natural continuations that help the user explore the topic further.

Return ONLY a JSON array of question strings, nothing else.
Example: ["How do I handle custom fields?", "What about workflow rules?", "Can you show a code example?"]

Conversation context:
User question: {question}
Assistant answer (summary): {answer_summary}

Suggested follow-up questions:"""


async def generate_follow_up_questions(
    client,
    model: str,
    question: str,
    answer: str,
    max_questions: int = 3,
) -> List[str]:
    """
    Generate follow-up questions based on the conversation context.
    Uses a fast model call to suggest relevant next questions.
    """
    if not client:
        return []
    
    answer_summary = answer[:500] + "..." if len(answer) > 500 else answer
    
    prompt = FOLLOW_UP_PROMPT.format(
        question=question,
        answer_summary=answer_summary,
    )
    
    try:
        from app.services.llm_client import llm_chat_completion_with_usage
        
        result = await llm_chat_completion_with_usage(
            client=client,
            model=model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.7,
            max_tokens=200,
        )
        
        content = result.get("content", "").strip()
        
        if content.startswith("["):
            questions = json.loads(content)
            if isinstance(questions, list):
                return [q for q in questions if isinstance(q, str)][:max_questions]
        
        lines = [line.strip().strip("-•").strip() for line in content.split("\n") if line.strip()]
        return [q for q in lines if q and "?" in q][:max_questions]
        
    except Exception as e:
        logger.warning(f"Failed to generate follow-up questions: {e}")
        return []


class RAGService:
    """RAG-based chat service with LLM and enhanced citation support"""

    def __init__(self):
        self.client = None
        if settings.openai_api_key:
            self.client = AsyncOpenAI(api_key=settings.openai_api_key)

    async def chat(
        self,
        org_id: str,
        message: str,
        history: List[Dict[str, str]] = None,
        target_crm: str = "dynamics365",
        llm_provider: Optional[str] = None,
        llm_api_key: Optional[str] = None,
        llm_model: Optional[str] = None,
        org_name: Optional[str] = None,
        vector_config: Optional[Any] = None,
        include_follow_ups: bool = True,
    ) -> Dict[str, Any]:
        """Process a chat message with RAG context, citations, and follow-up questions"""

        adapter = get_adapter(target_crm)
        store = get_store_for_request(vector_config)

        try:
            search_results = store.search(org_id, message, k=8, org_name=org_name)
            search_results = deduplicate_results(search_results)
            search_results = merge_adjacent_chunks(search_results)[:5]
        except Exception as e:
            logger.warning(f"Vector store search failed (chat will continue without RAG context): {e}")
            search_results = []

        doc_results = document_store.search(
            query=message,
            categories=[target_crm],
            top_k=3,
        )

        sources = [
            {
                "index": i + 1,
                "type": r.get("metadata", {}).get("type", "unknown"),
                "name": r.get("metadata", {}).get("name", "Unknown"),
                "content_preview": r.get("text", "")[:200] + "..." if len(r.get("text", "")) > 200 else r.get("text", ""),
            }
            for i, r in enumerate(search_results)
        ]

        context = self._build_context_with_numbers(search_results)
        doc_context = self._build_doc_context(doc_results)

        system_prompt = BASE_SYSTEM_PROMPT.format(
            target_crm=adapter.display_name,
            crm_specific_prompt=adapter.get_system_prompt(),
        )

        messages = [{"role": "system", "content": system_prompt}]

        if context:
            messages.append({
                "role": "system",
                "content": f"## User's Salesforce Metadata Context (cite as [Source N])\n{context}",
            })

        if doc_context:
            messages.append({
                "role": "system",
                "content": f"## {adapter.display_name} Documentation\n{doc_context}",
            })

        if history:
            for msg in history[-10:]:
                messages.append({
                    "role": msg.get("role", "user"),
                    "content": msg.get("content", ""),
                })

        messages.append({"role": "user", "content": message})

        client = get_llm_client(llm_provider, llm_api_key, self.client)
        model = llm_model or settings.openai_chat_model

        usage = None
        answer = ""
        if client:
            try:
                result = await llm_chat_completion_with_usage(
                    client=client,
                    model=model,
                    messages=messages,
                    temperature=0.7,
                    max_tokens=2000,
                )
                answer = result["content"]
                usage = result.get("usage")
            except Exception as e:
                logger.error(f"LLM error ({llm_provider or 'openai'}): {e}")
                answer = f"I apologize, but I'm having trouble generating a response. Error: {str(e)}"
        else:
            answer = (
                "No LLM provider configured. "
                "Please add an LLM provider in Connect LLM settings, "
                "or set OPENAI_API_KEY in your environment variables.\n\n"
                f"Your question: {message}\n\n"
                f"Context found: {len(search_results)} relevant metadata items."
            )

        _, cited_sources = extract_citations(answer, sources)

        follow_ups = []
        if include_follow_ups and client and answer:
            try:
                follow_ups = await generate_follow_up_questions(
                    client=client,
                    model=model,
                    question=message,
                    answer=answer,
                )
            except Exception as e:
                logger.warning(f"Failed to generate follow-up questions: {e}")

        response = {
            "response": answer,
            "sources": sources,
            "cited_sources": cited_sources,
            "follow_up_questions": follow_ups,
            "target_crm": adapter.display_name,
        }
        if usage:
            response["usage"] = usage

        return response

    async def chat_stream(
        self,
        org_id: str,
        message: str,
        history: List[Dict[str, str]] = None,
        target_crm: str = "dynamics365",
        llm_provider: Optional[str] = None,
        llm_api_key: Optional[str] = None,
        llm_model: Optional[str] = None,
        org_name: Optional[str] = None,
        vector_config: Optional[Any] = None,
        include_follow_ups: bool = True,
    ) -> AsyncGenerator[str, None]:
        """Streaming chat with RAG context, citations, and follow-ups. Yields SSE-formatted events."""

        adapter = get_adapter(target_crm)
        store = get_store_for_request(vector_config)

        try:
            search_results = store.search(org_id, message, k=8, org_name=org_name)
            search_results = deduplicate_results(search_results)
            search_results = merge_adjacent_chunks(search_results)[:5]
        except Exception as e:
            logger.warning(f"Vector store search failed (streaming chat will continue without RAG context): {e}")
            search_results = []
        doc_results = document_store.search(query=message, categories=[target_crm], top_k=3)

        sources = [
            {
                "index": i + 1,
                "type": r.get("metadata", {}).get("type", "unknown"),
                "name": r.get("metadata", {}).get("name", "Unknown"),
                "content_preview": r.get("text", "")[:200] + "..." if len(r.get("text", "")) > 200 else r.get("text", ""),
            }
            for i, r in enumerate(search_results)
        ]
        yield f"data: {json.dumps({'type': 'sources', 'sources': sources, 'target_crm': adapter.display_name})}\n\n"

        context = self._build_context_with_numbers(search_results)
        doc_context = self._build_doc_context(doc_results)

        system_prompt = BASE_SYSTEM_PROMPT.format(
            target_crm=adapter.display_name,
            crm_specific_prompt=adapter.get_system_prompt(),
        )

        messages = [{"role": "system", "content": system_prompt}]
        if context:
            messages.append({"role": "system", "content": f"## User's Salesforce Metadata Context (cite as [Source N])\n{context}"})
        if doc_context:
            messages.append({"role": "system", "content": f"## {adapter.display_name} Documentation\n{doc_context}"})
        if history:
            for msg in history[-10:]:
                messages.append({"role": msg.get("role", "user"), "content": msg.get("content", "")})
        messages.append({"role": "user", "content": message})

        client = get_llm_client(llm_provider, llm_api_key, self.client)
        model = llm_model or settings.openai_chat_model

        if not client:
            no_llm_msg = (
                "No LLM provider configured. "
                "Please add an LLM provider in Connect LLM settings."
            )
            yield f"data: {json.dumps({'type': 'chunk', 'content': no_llm_msg})}\n\n"
            yield f"data: {json.dumps({'type': 'done', 'usage': {'input_tokens': 0, 'output_tokens': 0, 'model': 'none'}, 'full_content': no_llm_msg})}\n\n"
            return

        full_content = ""
        try:
            async for event in llm_chat_completion_stream(
                client=client,
                model=model,
                messages=messages,
                temperature=0.7,
                max_tokens=2000,
            ):
                yield event
                
                try:
                    event_data = event.replace("data: ", "").strip()
                    if event_data and event_data != "[DONE]":
                        parsed = json.loads(event_data)
                        if parsed.get("type") == "chunk":
                            full_content += parsed.get("content", "")
                        elif parsed.get("type") == "done":
                            full_content = parsed.get("full_content", full_content)
                except (json.JSONDecodeError, AttributeError):
                    pass
        except Exception as e:
            logger.error(f"Streaming chat error ({llm_provider or 'openai'}): {e}")
            yield f"data: {json.dumps({'type': 'error', 'message': str(e)})}\n\n"
            return

        if full_content:
            _, cited_sources = extract_citations(full_content, sources)
            if cited_sources:
                yield f"data: {json.dumps({'type': 'citations', 'cited_sources': cited_sources})}\n\n"

        if include_follow_ups and client and full_content:
            try:
                follow_ups = await generate_follow_up_questions(
                    client=client,
                    model=model,
                    question=message,
                    answer=full_content,
                )
                if follow_ups:
                    yield f"data: {json.dumps({'type': 'follow_ups', 'questions': follow_ups})}\n\n"
            except Exception as e:
                logger.warning(f"Failed to generate follow-up questions in stream: {e}")

    def _build_context(self, results: List[Dict]) -> str:
        """Build context string from search results"""
        if not results:
            return ""

        parts = []
        for r in results[:5]:
            meta = r.get("metadata", {})
            text = r.get("text", "")
            parts.append(f"### {meta.get('type', 'item').title()}: {meta.get('name', 'Unknown')}\n{text[:500]}")

        return "\n\n".join(parts)

    def _build_context_with_numbers(self, results: List[Dict]) -> str:
        """Build context string with numbered sources for citation"""
        if not results:
            return ""

        parts = []
        for i, r in enumerate(results[:5], start=1):
            meta = r.get("metadata", {})
            text = r.get("text", "")
            source_type = meta.get('type', 'item').title()
            source_name = meta.get('name', 'Unknown')
            parts.append(f"### [Source {i}] {source_type}: {source_name}\n{text[:500]}")

        return "\n\n".join(parts)

    def _build_doc_context(self, results: List[Dict]) -> str:
        """Build context from document store results"""
        if not results:
            return ""

        parts = []
        for r in results[:3]:
            title = r.get("section_title", "Document")
            content = r.get("content", "")[:500]
            parts.append(f"### {title}\n{content}")

        return "\n\n".join(parts)


# Singleton
rag_service = RAGService()
