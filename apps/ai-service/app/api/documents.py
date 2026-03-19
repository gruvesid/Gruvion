from fastapi import APIRouter, UploadFile, File, Form, HTTPException
from typing import Optional
import uuid

from app.services.document_processor import document_processor
from app.services.document_store import document_store
from app.models.response import DocumentUploadResponse

router = APIRouter(prefix="/documents", tags=["Documents"])


@router.post("/upload", response_model=DocumentUploadResponse)
async def upload_document(
    file: UploadFile = File(...),
    category: str = Form(...),
    tags: Optional[str] = Form(None),
):
    """Upload a PDF document for knowledge base"""

    if file.content_type not in ["application/pdf"]:
        raise HTTPException(400, f"File type {file.content_type} not supported. Only PDF allowed.")

    content = await file.read()
    if len(content) > 50 * 1024 * 1024:
        raise HTTPException(400, "File too large. Maximum size is 50MB")

    document_id = str(uuid.uuid4())

    result = await document_processor.process_pdf(
        file_content=content,
        filename=file.filename or "document.pdf",
        document_id=document_id,
        category=category,
    )

    if not result["success"]:
        raise HTTPException(500, result.get("error", "Processing failed"))

    # Store chunks in vector store
    document_store.add_chunks(document_id, result["chunks"], category)

    return DocumentUploadResponse(
        document_id=document_id,
        filename=file.filename or "document.pdf",
        chunk_count=result["chunk_count"],
        status="completed",
    )


@router.delete("/{document_id}")
async def delete_document(document_id: str):
    """Delete a document and its chunks from knowledge base"""
    document_store.delete_document(document_id)
    return {"message": "Document deleted"}
