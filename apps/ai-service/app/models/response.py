from pydantic import BaseModel
from typing import List, Dict, Any, Optional


class ChatResponse(BaseModel):
    response: str
    sources: List[Dict[str, Any]] = []
    target_crm: Optional[str] = None
    usage: Optional["TokenUsage"] = None


class IndexResponse(BaseModel):
    success: bool
    chunks_indexed: int = 0
    message: str = ""
    collections_after: List[str] = []  # collection names in Qdrant after this index (for verification)
    qdrant_url: Optional[str] = None  # URL of Qdrant instance used (open this in browser to see collections)


class TokenUsage(BaseModel):
    input_tokens: int = 0
    output_tokens: int = 0
    model: str = ""


class MigrateResponse(BaseModel):
    converted_code: str
    target_language: str
    target_crm: str
    notes: List[str] = []
    usage: Optional[TokenUsage] = None


class DocumentUploadResponse(BaseModel):
    document_id: str
    filename: str
    chunk_count: int
    status: str


class WisdomSearchResult(BaseModel):
    objectApiName: Optional[str] = None
    label: Optional[str] = None
    groupByHint: Optional[str] = None
    fieldNames: List[str] = []
    score: float = 0.0


class WisdomSearchResponse(BaseModel):
    results: List[WisdomSearchResult]
    objectApiName: Optional[str] = None  # top match for convenience
    groupByHint: Optional[str] = None
