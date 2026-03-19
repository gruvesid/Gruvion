"""
Phase 2.3 — AI Knowledge Article Generation
Generate structured knowledge base articles from topics, grounded in indexed content.
"""

import json
import logging
import re
from typing import Dict, Any, List, Optional, Tuple
from dataclasses import dataclass

from app.config import settings
from app.services.llm_client import get_llm_client, llm_chat_completion_with_usage
from app.services.vectorstore import get_store_for_request

logger = logging.getLogger(__name__)


@dataclass
class GeneratedArticle:
    title: str
    content: str
    summary: str
    sections: List[Dict[str, str]]
    sources_used: List[str]
    suggested_tags: List[str]
    word_count: int


ARTICLE_GENERATION_PROMPT = """You are an expert technical writer creating well-structured knowledge base articles.

## Instructions
Write a comprehensive, professional knowledge base article about the topic. Structure it with:
1. A clear, descriptive title (H1)
2. An executive summary (2-3 sentences)
3. Relevant H2 sections covering key aspects
4. Practical examples, steps, or use cases where appropriate
5. A brief conclusion or key takeaways

## Guidelines
- Use clear, professional markdown formatting
- Include specific details and actionable information
- If context is provided, incorporate relevant information with source citations [Source Name]
- Target 400-800 words for comprehensive coverage
- Make content scannable with bullet points and short paragraphs

## Context from Knowledge Base
{context}

## Topic
{topic}

## Additional Instructions
{additional_instructions}

Write the article now:"""


SUMMARY_EXTRACTION_PROMPT = """Extract a 2-3 sentence executive summary from this article:

{content}

Return ONLY the summary, nothing else."""


TAGS_EXTRACTION_PROMPT = """Analyze this article and suggest 3-5 relevant tags/keywords.

Article:
{content}

Return ONLY a JSON array of tag strings. Example: ["api", "authentication", "security"]"""


SECTION_EXTRACTION_PROMPT = """Extract the main sections from this markdown article.

Article:
{content}

Return a JSON array of objects with "title" and "content" for each H2 section.
Example: [{"title": "Getting Started", "content": "..."}, {"title": "Configuration", "content": "..."}]

Return ONLY valid JSON."""


class KnowledgeGenerator:
    """Generate knowledge base articles with AI assistance."""
    
    def __init__(self):
        self._default_model = settings.openai_chat_model
    
    async def generate_article(
        self,
        topic: str,
        collection_name: Optional[str] = None,
        vector_config: Optional[Any] = None,
        llm_provider: Optional[str] = None,
        llm_api_key: Optional[str] = None,
        llm_model: Optional[str] = None,
        additional_instructions: str = "",
        use_knowledge_base: bool = True,
        max_context_chunks: int = 8,
    ) -> GeneratedArticle:
        """
        Generate a knowledge base article from a topic.
        
        Args:
            topic: The topic to write about
            collection_name: Vector collection to search for context
            vector_config: Vector store configuration
            llm_provider: LLM provider name
            llm_api_key: LLM API key
            llm_model: LLM model name
            additional_instructions: Extra instructions for article generation
            use_knowledge_base: Whether to search KB for context
            max_context_chunks: Maximum context chunks to include
            
        Returns:
            GeneratedArticle with title, content, sections, and metadata
        """
        client = get_llm_client(llm_provider, llm_api_key)
        if not client:
            raise ValueError("No LLM configured")
        
        model = llm_model or self._default_model
        
        context_text = ""
        sources_used = []
        
        if use_knowledge_base and collection_name:
            try:
                store = get_store_for_request(vector_config)
                results = store.search(
                    collection_name=collection_name,
                    query=topic,
                    k=max_context_chunks,
                )
                
                for r in results:
                    text = r.get("text", "")
                    source = r.get("metadata", {}).get("name", "Unknown")
                    if text:
                        context_text += f"\n[{source}]\n{text[:600]}\n"
                        if source not in sources_used:
                            sources_used.append(source)
                
                logger.info(f"Article generation: found {len(sources_used)} sources for topic '{topic}'")
            except Exception as e:
                logger.warning(f"Article generation KB search failed: {e}")
        
        if not context_text:
            context_text = "(No relevant context found in knowledge base)"
        
        prompt = ARTICLE_GENERATION_PROMPT.format(
            context=context_text,
            topic=topic,
            additional_instructions=additional_instructions or "None",
        )
        
        result = await llm_chat_completion_with_usage(
            client=client,
            model=model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.4,
            max_tokens=2500,
        )
        
        raw_content = result.get("content", "").strip()
        
        title, content = self._extract_title(raw_content)
        if not title:
            title = topic.title()
        
        summary = await self._extract_summary(client, model, raw_content)
        sections = await self._extract_sections(client, model, raw_content)
        tags = await self._extract_tags(client, model, raw_content)
        
        word_count = len(raw_content.split())
        
        return GeneratedArticle(
            title=title,
            content=content,
            summary=summary,
            sections=sections,
            sources_used=sources_used,
            suggested_tags=tags,
            word_count=word_count,
        )
    
    async def expand_article(
        self,
        existing_content: str,
        expansion_topic: str,
        llm_provider: Optional[str] = None,
        llm_api_key: Optional[str] = None,
        llm_model: Optional[str] = None,
    ) -> str:
        """Expand an existing article with a new section."""
        client = get_llm_client(llm_provider, llm_api_key)
        if not client:
            raise ValueError("No LLM configured")
        
        model = llm_model or self._default_model
        
        prompt = f"""Expand this knowledge base article by adding a new section about "{expansion_topic}".

## Existing Article
{existing_content}

## Instructions
- Add a new H2 section about the requested topic
- Maintain the same writing style and tone
- Add practical details and examples
- Return ONLY the new section content (starting with ## heading)

New section:"""
        
        result = await llm_chat_completion_with_usage(
            client=client,
            model=model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.4,
            max_tokens=800,
        )
        
        return result.get("content", "").strip()
    
    async def improve_article(
        self,
        content: str,
        improvement_type: str = "clarity",
        llm_provider: Optional[str] = None,
        llm_api_key: Optional[str] = None,
        llm_model: Optional[str] = None,
    ) -> Tuple[str, List[str]]:
        """
        Improve an existing article.
        
        Args:
            content: The article content
            improvement_type: Type of improvement (clarity, depth, examples, structure)
            
        Returns:
            Tuple of (improved_content, list_of_changes_made)
        """
        client = get_llm_client(llm_provider, llm_api_key)
        if not client:
            raise ValueError("No LLM configured")
        
        model = llm_model or self._default_model
        
        improvement_instructions = {
            "clarity": "Improve clarity, simplify complex sentences, and make the content easier to understand.",
            "depth": "Add more technical depth, details, and explanations.",
            "examples": "Add practical examples, code snippets, or use cases.",
            "structure": "Improve the structure, add better headings, and improve information flow.",
        }
        
        instruction = improvement_instructions.get(improvement_type, improvement_instructions["clarity"])
        
        prompt = f"""Improve this knowledge base article.

## Article
{content}

## Improvement Goal
{instruction}

## Instructions
Return a JSON object with:
- "content": the improved article (full markdown)
- "changes": array of strings describing what was changed

Return ONLY valid JSON."""
        
        result = await llm_chat_completion_with_usage(
            client=client,
            model=model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.3,
            max_tokens=3000,
        )
        
        response = result.get("content", "{}").strip()
        
        try:
            if response.startswith("```"):
                response = response.split("```")[1]
                if response.startswith("json"):
                    response = response[4:]
            
            data = json.loads(response)
            return data.get("content", content), data.get("changes", [])
        except json.JSONDecodeError:
            return response, ["Content was rewritten"]
    
    def _extract_title(self, content: str) -> Tuple[str, str]:
        """Extract H1 title from content, return (title, remaining_content)."""
        lines = content.split("\n")
        title = ""
        content_start = 0
        
        for i, line in enumerate(lines):
            if line.strip().startswith("# "):
                title = line.strip()[2:].strip()
                content_start = i + 1
                break
        
        remaining = "\n".join(lines[content_start:]).strip()
        return title, remaining
    
    async def _extract_summary(self, client, model: str, content: str) -> str:
        """Extract executive summary from article."""
        try:
            result = await llm_chat_completion_with_usage(
                client=client,
                model=model,
                messages=[{"role": "user", "content": SUMMARY_EXTRACTION_PROMPT.format(content=content[:2000])}],
                temperature=0,
                max_tokens=200,
            )
            return result.get("content", "").strip()
        except Exception as e:
            logger.warning(f"Summary extraction failed: {e}")
            return ""
    
    async def _extract_sections(self, client, model: str, content: str) -> List[Dict[str, str]]:
        """Extract sections from article."""
        try:
            result = await llm_chat_completion_with_usage(
                client=client,
                model=model,
                messages=[{"role": "user", "content": SECTION_EXTRACTION_PROMPT.format(content=content[:3000])}],
                temperature=0,
                max_tokens=1000,
            )
            response = result.get("content", "[]").strip()
            if response.startswith("```"):
                response = response.split("```")[1]
                if response.startswith("json"):
                    response = response[4:]
            return json.loads(response)
        except Exception as e:
            logger.warning(f"Section extraction failed: {e}")
            sections = []
            current_section = None
            for line in content.split("\n"):
                if line.strip().startswith("## "):
                    if current_section:
                        sections.append(current_section)
                    current_section = {"title": line.strip()[3:].strip(), "content": ""}
                elif current_section:
                    current_section["content"] += line + "\n"
            if current_section:
                sections.append(current_section)
            return sections
    
    async def _extract_tags(self, client, model: str, content: str) -> List[str]:
        """Extract suggested tags from article."""
        try:
            result = await llm_chat_completion_with_usage(
                client=client,
                model=model,
                messages=[{"role": "user", "content": TAGS_EXTRACTION_PROMPT.format(content=content[:1500])}],
                temperature=0,
                max_tokens=100,
            )
            response = result.get("content", "[]").strip()
            if response.startswith("```"):
                response = response.split("```")[1]
                if response.startswith("json"):
                    response = response[4:]
            tags = json.loads(response)
            return [str(t).lower() for t in tags[:5]] if isinstance(tags, list) else []
        except Exception as e:
            logger.warning(f"Tags extraction failed: {e}")
            return []


knowledge_generator = KnowledgeGenerator()
