from pathlib import Path

from pydantic_settings import BaseSettings

# Repo root .env (config is at apps/ai-service/app/config.py -> repo root = 4 levels up)
_REPO_ROOT_ENV = Path(__file__).resolve().parent.parent.parent.parent / ".env"


class Settings(BaseSettings):
    # Application
    app_name: str = "SF2D365 AI Service"
    debug: bool = True

    # OpenAI
    openai_api_key: str = ""
    openai_chat_model: str = "gpt-4o"
    openai_embedding_model: str = "text-embedding-3-small"

    # Vector store: "qdrant" (default, requires Qdrant server) or "faiss" (local files, no server)
    vector_store_backend: str = "qdrant"
    # Qdrant (used when vector_store_backend=qdrant)
    qdrant_url: str = "http://localhost:6333"
    qdrant_api_key: str = ""
    # Create Qdrant collections as "Simple Hybrid Search" (dense + sparse). Set QDRANT_HYBRID=true to enable (some qdrant-client versions require single-vector).
    qdrant_hybrid: bool = False
    # FAISS (used when vector_store_backend=faiss): directory for index files
    faiss_index_path: str = ""
    vector_size: int = 1536  # OpenAI text-embedding-3-small

    # Re-ranking (optional; Orbit Phase 1.5)
    cohere_api_key: str = ""

    # Database
    database_url: str = "postgresql://sf2d365:sf2d365_local@localhost:5432/sf2d365"

    # Redis
    redis_url: str = "redis://localhost:6379"

    # API Gateway
    api_url: str = "http://localhost:4000"

    class Config:
        # Load repo root .env so QDRANT_URL etc. are always found
        env_file = (str(_REPO_ROOT_ENV), ".env")
        env_file_encoding = "utf-8"
        extra = "ignore"


settings = Settings()
