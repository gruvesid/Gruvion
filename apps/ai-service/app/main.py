from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
import logging

from app.config import settings
from app.api.routes import router as api_router
from app.api.documents import router as documents_router
from app.api.orbit_routes import router as orbit_router
from app.api.knowledge_routes import router as knowledge_v1_router
from app.api.pulse_routes import router as pulse_router
from app.api.fabric_routes import router as fabric_router
from app.api.deploy_routes import router as deploy_router

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: verify Qdrant is reachable so Index to Qdrant actually creates collections
    logger.info(f"Starting {settings.app_name}")
    logger.info("Vector test endpoint: POST /api/vector/collections (Connect Vector)")
    logger.info(f"Qdrant URL: {settings.qdrant_url}")
    try:
        from app.services.vectorstore import vector_store
        names = vector_store.list_collection_names()
        logger.info(f"Qdrant OK. Existing collections: {names or '(none)'}")
    except Exception as e:
        logger.warning(
            "Qdrant check failed (Connect Vector test may still work with your own config). %s. "
            "Install deps in venv: pip install -r requirements.txt. Or start Qdrant: docker compose -f docker/docker-compose.dev.yml up -d qdrant",
            e,
        )
    yield
    # Shutdown
    logger.info("Shutting down AI Service")


app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    lifespan=lifespan,
)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://localhost:3001", "http://localhost:4000", "http://localhost:4001"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.post("/embed")
async def embed_texts(request: Request):
    """Return embedding vectors for texts (OpenAI only). Used by API for index-to-Qdrant. Accepts optional embedding_model, vector_size from Connect Vector."""
    try:
        body = await request.json() if request.headers.get("content-type", "").startswith("application/json") else {}
        if not isinstance(body, dict):
            body = {}
        texts = body.get("texts") or []
        embedding_model = body.get("embedding_model") or None
        api_key = body.get("api_key") or None
        vector_size = body.get("vector_size")
        if vector_size is not None:
            try:
                vector_size = int(vector_size)
            except (TypeError, ValueError):
                vector_size = None
    except Exception:
        texts = []
        embedding_model = None
        api_key = None
        vector_size = None
    if not texts or not isinstance(texts, list):
        return {"vectors": []}
    from app.services.vectorstore import _openai_embed_batch
    vectors = _openai_embed_batch([str(t) for t in texts], model=embedding_model, vector_size=vector_size, api_key=api_key)
    return {"vectors": vectors}


@app.get("/health")
async def health_check():
    from app.services.vectorstore import vector_store
    backend = (getattr(settings, "vector_store_backend", "qdrant") or "qdrant").strip().lower()
    vector_ok = False
    try:
        vector_store.list_collection_names()
        vector_ok = True
    except Exception:
        pass
    return {
        "status": "healthy",
        "service": "ai-service",
        "vector_store_backend": backend,
        "qdrant_url": settings.qdrant_url if backend == "qdrant" else "",
        "qdrant_reachable": vector_ok,
        "vector_test_endpoint": "POST /api/vector/collections",
    }


def _normalize_vector_config(vc):
    """Build object with .provider, .api_key, .url, .embedding_model, .vector_size for get_store_for_request."""
    if not vc or not isinstance(vc, dict):
        return None
    class _VC:
        pass
    obj = _VC()
    obj.provider = vc.get("provider") or ""
    obj.api_key = vc.get("api_key") or ""
    obj.url = vc.get("url")
    obj.embedding_model = vc.get("embedding_model") or None
    try:
        vs = vc.get("vector_size")
        obj.vector_size = int(vs) if vs is not None else None
    except (TypeError, ValueError):
        obj.vector_size = None
    return obj


# Vector test endpoint — registered early so it's always available (Connect Vector)
@app.post("/api/vector/collections")
async def api_vector_collections_test(request: Request):
    """Test vector connection (Pinecone/Qdrant). Body: { vector_config?: { provider, api_key, url } }."""
    try:
        body = await request.json() if request.headers.get("content-type", "").startswith("application/json") else {}
        if not isinstance(body, dict):
            body = {}
        from app.services.vectorstore import get_store_for_request
        vc = _normalize_vector_config(body.get("vector_config"))
        store = get_store_for_request(vc)
        names = store.list_collection_names()
        backend = getattr(vc, "provider", None) if vc else None
        if not backend:
            backend = getattr(settings, "vector_store_backend", "qdrant") or "qdrant"
        return {"collections": names, "backend": backend, "error": None}
    except Exception as e:
        logger.warning(f"api/vector/collections: {e}")
        return {"collections": [], "backend": None, "error": str(e)}


# Include API routes (index, chat, wisdom, etc.)
app.include_router(api_router)
app.include_router(documents_router)
app.include_router(orbit_router, prefix="/orbit")
app.include_router(pulse_router, prefix="/pulse")
app.include_router(knowledge_v1_router, prefix="/v1")
app.include_router(fabric_router, prefix="/fabric")
app.include_router(deploy_router)


@app.get("/")
async def root():
    return {
        "name": settings.app_name,
        "version": "0.1.0",
    }
