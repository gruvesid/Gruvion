import logging
from typing import List, Dict, Any, Optional

from app.services.vectorstore import vector_store, GLOBAL_DOCS_COLLECTION

logger = logging.getLogger(__name__)


class DocumentStore:
    """Vector store for uploaded documents (Global Knowledge Base) — uses Qdrant."""

    def add_chunks(self, document_id: str, chunks: List[Dict], category: str = None):
        """Add document chunks to the global knowledge base"""
        documents = []
        metadatas = []
        ids = []

        for chunk in chunks:
            documents.append(chunk["content"])
            metadatas.append({
                "document_id": document_id,
                "category": category or "",
                "section_title": chunk.get("section_title", ""),
                "source": chunk.get("metadata", {}).get("source", ""),
            })
            ids.append(f"doc_{document_id}_chunk_{chunk['chunk_index']}")

        if documents:
            vector_store.upsert_documents(
                GLOBAL_DOCS_COLLECTION,
                ids=ids,
                documents=documents,
                metadatas=metadatas,
            )
        logger.info(f"Added {len(documents)} chunks for document {document_id}")

    def search(
        self,
        query: str,
        categories: List[str] = None,
        top_k: int = 5,
    ) -> List[Dict[str, Any]]:
        """Search documents by semantic similarity"""
        filter_payload = {"category": categories} if categories else None
        return vector_store.search_documents(
            GLOBAL_DOCS_COLLECTION,
            query=query,
            k=top_k,
            filter_payload=filter_payload,
        )

    def delete_document(self, document_id: str):
        """Delete all chunks for a document"""
        try:
            point_ids = vector_store.get_document_ids_by_filter(
                GLOBAL_DOCS_COLLECTION,
                document_id=document_id,
            )
            if point_ids:
                vector_store.delete_document_chunks(
                    GLOBAL_DOCS_COLLECTION,
                    point_ids,
                )
                logger.info(f"Deleted chunks for document {document_id}")
        except Exception as e:
            logger.error(f"Delete document error: {e}")


document_store = DocumentStore()
