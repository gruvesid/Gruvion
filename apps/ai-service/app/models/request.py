from pydantic import BaseModel
from typing import List, Dict, Any, Optional


class VectorConfig(BaseModel):
    """Per-request vector DB config (from Connect Vector). When present, overrides env."""
    provider: str  # "pinecone" | "qdrant"
    api_key: str = ""
    url: Optional[str] = None  # required for Qdrant Cloud
    embedding_model: Optional[str] = None  # e.g. text-embedding-3-small
    vector_size: Optional[int] = None  # 1536 or 3072


class ChatRequest(BaseModel):
    org_id: str
    message: str
    history: List[Dict[str, str]] = []
    target_crm: str = "dynamics365"
    llm_provider: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_model: Optional[str] = None
    org_name: Optional[str] = None
    vector_config: Optional[VectorConfig] = None


class IndexRequest(BaseModel):
    org_id: str
    metadata: Dict[str, Any]
    org_name: Optional[str] = None
    vector_config: Optional[VectorConfig] = None


class MigrateRequest(BaseModel):
    code: str
    component_type: str
    org_id: str
    target_crm: str = "dynamics365"
    llm_provider: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_model: Optional[str] = None
    component_name: Optional[str] = None
    rulebook_system_prompt: Optional[str] = None  # overrides default CONVERSION_PROMPT
    rulebook_rules: Optional[str] = None           # prepended to user prompt
    field_mapping_context: Optional[str] = None    # Salesforce → Dataverse field mapping


class DocumentUploadRequest(BaseModel):
    category: str
    tags: Optional[List[str]] = None


class WisdomIndexRequest(BaseModel):
    org_id: str
    objects: List[Dict[str, Any]]  # [{ apiName, label, recordCount, fieldNames?, relationships? }]
    org_name: Optional[str] = None
    vector_config: Optional[VectorConfig] = None


class WisdomSearchRequest(BaseModel):
    org_id: str
    message: str
    top_k: int = 3
    org_name: Optional[str] = None
    vector_config: Optional[VectorConfig] = None


class DeleteVectorsBody(BaseModel):
    """Optional body for DELETE /delete/{org_id} to pass vector_config."""
    org_name: Optional[str] = None
    vector_config: Optional[VectorConfig] = None


class VectorTestRequest(BaseModel):
    """Request body for POST /vector/collections to test credentials."""
    vector_config: Optional[VectorConfig] = None


class EmbedRequest(BaseModel):
    """Request body for POST /embed: texts to embed via OpenAI. Returns vectors only (no Qdrant)."""
    texts: List[str]
    embedding_model: Optional[str] = None  # from Connect Vector; else use settings
    vector_size: Optional[int] = None  # from Connect Vector; else use settings
    api_key: Optional[str] = None  # user's OpenAI key from LLM connector; overrides OPENAI_API_KEY env


class KnowledgeSearchRequest(BaseModel):
    """Phase 3.3 — Cross-app knowledge search. Caller app gets shared + its own namespace."""
    query: str
    org_id: str
    caller_app: str = "orbit"  # 'orbit', 'shift', 'sense'
    namespaces: List[str] = []  # empty = all accessible (shared + caller_app)
    limit: int = 10
    filter_payload: Dict[str, Any] = {}
