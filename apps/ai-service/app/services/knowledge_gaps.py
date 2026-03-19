"""
Phase 2.3 — Knowledge Gap Detection
Analyze search queries and identify topics that need better coverage.
"""

import json
import logging
from typing import Dict, Any, List, Optional
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from collections import Counter

from app.config import settings
from app.services.llm_client import get_llm_client, llm_chat_completion_with_usage

logger = logging.getLogger(__name__)


@dataclass
class SearchQuery:
    query: str
    timestamp: str
    user_id: Optional[str] = None
    collection: Optional[str] = None
    result_count: int = 0
    satisfaction_score: Optional[float] = None  # 0-1, based on user behavior


@dataclass
class KnowledgeGap:
    topic: str
    description: str
    query_count: int
    sample_queries: List[str]
    avg_satisfaction: Optional[float]
    priority: str  # "high", "medium", "low"
    suggested_articles: List[str]
    first_seen: str
    last_seen: str


@dataclass
class GapAnalysisReport:
    analysis_period: str
    total_queries_analyzed: int
    gaps: List[KnowledgeGap]
    top_performing_topics: List[Dict[str, Any]]
    recommendations: List[str]
    generated_at: str = field(default_factory=lambda: datetime.utcnow().isoformat())


GAP_ANALYSIS_PROMPT = """Analyze these search queries and identify knowledge gaps.

## Search Queries (with result counts)
{queries}

## Instructions
Identify patterns in queries that had low or zero results. Group related queries into topics.
For each gap:
1. Name the topic clearly
2. Describe what information is missing
3. Estimate priority based on frequency
4. Suggest specific articles that would help

Return a JSON array of gaps:
[
  {{
    "topic": "Topic Name",
    "description": "What information is missing and why users need it",
    "priority": "high|medium|low",
    "suggested_articles": ["Article 1 title", "Article 2 title"]
  }}
]

Focus on actionable gaps that can be addressed by creating content.
Return ONLY valid JSON."""


TOPIC_CLUSTERING_PROMPT = """Group these search queries into topic clusters.

## Queries
{queries}

## Instructions
Group related queries into 5-10 topic clusters. For each cluster:
- Give it a clear topic name
- List the queries that belong to it
- Estimate user intent

Return JSON:
[
  {{
    "topic": "Topic Name",
    "queries": ["query1", "query2"],
    "intent": "What users are trying to accomplish"
  }}
]

Return ONLY valid JSON."""


class KnowledgeGapDetector:
    """Detect and analyze knowledge gaps from search queries."""
    
    def __init__(self):
        self._query_history: List[SearchQuery] = []
        self._max_history = 10000
    
    def record_query(
        self,
        query: str,
        result_count: int,
        user_id: Optional[str] = None,
        collection: Optional[str] = None,
        satisfaction_score: Optional[float] = None,
    ) -> None:
        """Record a search query for gap analysis."""
        self._query_history.append(SearchQuery(
            query=query,
            timestamp=datetime.utcnow().isoformat(),
            user_id=user_id,
            collection=collection,
            result_count=result_count,
            satisfaction_score=satisfaction_score,
        ))
        
        if len(self._query_history) > self._max_history:
            self._query_history = self._query_history[-self._max_history:]
    
    def get_low_result_queries(
        self,
        max_results_threshold: int = 2,
        days: int = 30,
        collection: Optional[str] = None,
    ) -> List[SearchQuery]:
        """Get queries with low or zero results."""
        cutoff = datetime.utcnow() - timedelta(days=days)
        
        return [
            q for q in self._query_history
            if q.result_count <= max_results_threshold
            and datetime.fromisoformat(q.timestamp) >= cutoff
            and (collection is None or q.collection == collection)
        ]
    
    def get_query_frequency(
        self,
        days: int = 30,
        collection: Optional[str] = None,
    ) -> Dict[str, int]:
        """Get frequency of each query."""
        cutoff = datetime.utcnow() - timedelta(days=days)
        
        queries = [
            q.query.lower().strip()
            for q in self._query_history
            if datetime.fromisoformat(q.timestamp) >= cutoff
            and (collection is None or q.collection == collection)
        ]
        
        return dict(Counter(queries).most_common(100))
    
    async def analyze_gaps(
        self,
        llm_provider: Optional[str] = None,
        llm_api_key: Optional[str] = None,
        llm_model: Optional[str] = None,
        days: int = 30,
        collection: Optional[str] = None,
        min_query_count: int = 2,
    ) -> GapAnalysisReport:
        """
        Analyze search queries to identify knowledge gaps.
        
        Args:
            llm_provider: LLM provider for analysis
            llm_api_key: LLM API key
            llm_model: LLM model
            days: Number of days to analyze
            collection: Limit to specific collection
            min_query_count: Minimum queries to consider a pattern
            
        Returns:
            GapAnalysisReport with identified gaps and recommendations
        """
        low_result_queries = self.get_low_result_queries(
            max_results_threshold=2,
            days=days,
            collection=collection,
        )
        
        query_freq = {}
        for q in low_result_queries:
            key = q.query.lower().strip()
            if key not in query_freq:
                query_freq[key] = {"count": 0, "queries": [], "results": []}
            query_freq[key]["count"] += 1
            if len(query_freq[key]["queries"]) < 3:
                query_freq[key]["queries"].append(q.query)
            query_freq[key]["results"].append(q.result_count)
        
        significant_queries = {
            k: v for k, v in query_freq.items()
            if v["count"] >= min_query_count
        }
        
        if not significant_queries:
            return GapAnalysisReport(
                analysis_period=f"Last {days} days",
                total_queries_analyzed=len(self._query_history),
                gaps=[],
                top_performing_topics=[],
                recommendations=["Not enough query data to identify gaps. Continue collecting search queries."],
            )
        
        client = get_llm_client(llm_provider, llm_api_key)
        if not client:
            return self._basic_gap_analysis(significant_queries, days)
        
        model = llm_model or settings.openai_chat_model
        
        queries_text = "\n".join([
            f"- \"{k}\" (searched {v['count']}x, avg results: {sum(v['results'])/len(v['results']):.1f})"
            for k, v in sorted(significant_queries.items(), key=lambda x: -x[1]["count"])[:50]
        ])
        
        try:
            result = await llm_chat_completion_with_usage(
                client=client,
                model=model,
                messages=[{"role": "user", "content": GAP_ANALYSIS_PROMPT.format(queries=queries_text)}],
                temperature=0.3,
                max_tokens=1500,
            )
            
            response = result.get("content", "[]").strip()
            if response.startswith("```"):
                response = response.split("```")[1]
                if response.startswith("json"):
                    response = response[4:]
            
            gaps_data = json.loads(response)
            
            gaps = []
            for g in gaps_data:
                topic = g.get("topic", "Unknown")
                matching_queries = [
                    k for k in significant_queries.keys()
                    if topic.lower() in k or any(word in k for word in topic.lower().split())
                ]
                
                query_count = sum(significant_queries[q]["count"] for q in matching_queries) if matching_queries else 1
                sample_queries = []
                for q in matching_queries[:3]:
                    sample_queries.extend(significant_queries[q]["queries"][:2])
                
                gaps.append(KnowledgeGap(
                    topic=topic,
                    description=g.get("description", ""),
                    query_count=query_count,
                    sample_queries=sample_queries[:5],
                    avg_satisfaction=None,
                    priority=g.get("priority", "medium"),
                    suggested_articles=g.get("suggested_articles", []),
                    first_seen=datetime.utcnow().isoformat(),
                    last_seen=datetime.utcnow().isoformat(),
                ))
            
            gaps.sort(key=lambda g: {"high": 0, "medium": 1, "low": 2}.get(g.priority, 1))
            
        except Exception as e:
            logger.error(f"LLM gap analysis failed: {e}")
            return self._basic_gap_analysis(significant_queries, days)
        
        all_queries = self.get_query_frequency(days=days, collection=collection)
        top_queries = list(all_queries.items())[:10]
        
        recommendations = self._generate_recommendations(gaps, significant_queries)
        
        return GapAnalysisReport(
            analysis_period=f"Last {days} days",
            total_queries_analyzed=len([
                q for q in self._query_history
                if datetime.fromisoformat(q.timestamp) >= datetime.utcnow() - timedelta(days=days)
            ]),
            gaps=gaps,
            top_performing_topics=[
                {"query": q, "count": c} for q, c in top_queries
            ],
            recommendations=recommendations,
        )
    
    async def cluster_queries(
        self,
        llm_provider: Optional[str] = None,
        llm_api_key: Optional[str] = None,
        llm_model: Optional[str] = None,
        days: int = 30,
        collection: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """
        Cluster recent queries into topic groups.
        
        Returns list of topic clusters with queries and intent.
        """
        cutoff = datetime.utcnow() - timedelta(days=days)
        
        queries = list(set([
            q.query.strip()
            for q in self._query_history
            if datetime.fromisoformat(q.timestamp) >= cutoff
            and (collection is None or q.collection == collection)
        ]))[:100]
        
        if len(queries) < 5:
            return []
        
        client = get_llm_client(llm_provider, llm_api_key)
        if not client:
            return []
        
        model = llm_model or settings.openai_chat_model
        
        queries_text = "\n".join([f"- {q}" for q in queries])
        
        try:
            result = await llm_chat_completion_with_usage(
                client=client,
                model=model,
                messages=[{"role": "user", "content": TOPIC_CLUSTERING_PROMPT.format(queries=queries_text)}],
                temperature=0.3,
                max_tokens=1000,
            )
            
            response = result.get("content", "[]").strip()
            if response.startswith("```"):
                response = response.split("```")[1]
                if response.startswith("json"):
                    response = response[4:]
            
            return json.loads(response)
        except Exception as e:
            logger.error(f"Query clustering failed: {e}")
            return []
    
    def _basic_gap_analysis(
        self,
        significant_queries: Dict[str, Dict],
        days: int,
    ) -> GapAnalysisReport:
        """Generate basic gap analysis without LLM."""
        gaps = []
        
        for query, data in sorted(significant_queries.items(), key=lambda x: -x[1]["count"])[:10]:
            gaps.append(KnowledgeGap(
                topic=query.title(),
                description=f"Users searched for '{query}' but found few results",
                query_count=data["count"],
                sample_queries=data["queries"][:3],
                avg_satisfaction=None,
                priority="high" if data["count"] >= 5 else "medium",
                suggested_articles=[f"Guide to {query.title()}", f"{query.title()} FAQ"],
                first_seen=datetime.utcnow().isoformat(),
                last_seen=datetime.utcnow().isoformat(),
            ))
        
        return GapAnalysisReport(
            analysis_period=f"Last {days} days",
            total_queries_analyzed=sum(d["count"] for d in significant_queries.values()),
            gaps=gaps,
            top_performing_topics=[],
            recommendations=[
                "Consider creating content for the identified topics",
                "Review and expand existing documentation",
            ],
        )
    
    def _generate_recommendations(
        self,
        gaps: List[KnowledgeGap],
        significant_queries: Dict[str, Dict],
    ) -> List[str]:
        """Generate actionable recommendations based on analysis."""
        recommendations = []
        
        high_priority = [g for g in gaps if g.priority == "high"]
        if high_priority:
            topics = ", ".join([g.topic for g in high_priority[:3]])
            recommendations.append(f"High priority: Create content for {topics}")
        
        total_gap_queries = sum(g.query_count for g in gaps)
        if total_gap_queries > 20:
            recommendations.append(
                f"Consider bulk content creation - {total_gap_queries} queries are affected by knowledge gaps"
            )
        
        unique_patterns = len(set(g.topic.split()[0].lower() for g in gaps if g.topic))
        if unique_patterns < len(gaps) / 2:
            recommendations.append(
                "Multiple gaps share common themes - consider creating comprehensive guides"
            )
        
        if not recommendations:
            recommendations.append("Knowledge base coverage is good. Continue monitoring for new gaps.")
        
        return recommendations
    
    def get_stats(
        self,
        days: int = 30,
        collection: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Get query statistics."""
        cutoff = datetime.utcnow() - timedelta(days=days)
        
        recent_queries = [
            q for q in self._query_history
            if datetime.fromisoformat(q.timestamp) >= cutoff
            and (collection is None or q.collection == collection)
        ]
        
        if not recent_queries:
            return {
                "total_queries": 0,
                "unique_queries": 0,
                "zero_result_rate": 0,
                "avg_results": 0,
            }
        
        zero_results = sum(1 for q in recent_queries if q.result_count == 0)
        
        return {
            "total_queries": len(recent_queries),
            "unique_queries": len(set(q.query.lower().strip() for q in recent_queries)),
            "zero_result_rate": zero_results / len(recent_queries),
            "avg_results": sum(q.result_count for q in recent_queries) / len(recent_queries),
            "queries_per_day": len(recent_queries) / days,
        }


knowledge_gap_detector = KnowledgeGapDetector()
