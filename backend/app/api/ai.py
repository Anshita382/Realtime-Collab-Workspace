from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from pydantic import BaseModel
from uuid import UUID
import json
import httpx

from app.core.database import get_db
from app.core.auth import get_current_user
from app.core.config import get_settings
from app.models.models import User, Document

router = APIRouter(prefix="/api/ai", tags=["ai"])


class AIRequest(BaseModel):
    action: str  # "summarize" | "action_items" | "ask"
    question: str = ""


class AIResponse(BaseModel):
    result: str


def extract_text(content: dict) -> str:
    """Recursively extract text from TipTap JSON."""
    texts = []
    if isinstance(content, dict):
        if content.get("type") == "text":
            texts.append(content.get("text", ""))
        for child in content.get("content", []):
            texts.append(extract_text(child))
    elif isinstance(content, list):
        for item in content:
            texts.append(extract_text(item))
    return " ".join(t for t in texts if t)


@router.post("/documents/{doc_id}", response_model=AIResponse)
async def ai_action(doc_id: UUID, req: AIRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    settings = get_settings()
    result = await db.execute(select(Document).where(Document.id == doc_id))
    doc = result.scalar_one_or_none()
    if not doc:
        raise HTTPException(404, "Document not found")

    doc_text = extract_text(doc.content)
    if not doc_text.strip():
        return AIResponse(result="Document is empty. Add some content first.")

    prompts = {
        "summarize": f"Summarize the following document concisely:\n\n{doc_text}",
        "action_items": f"Extract action items from the following document as a bulleted list:\n\n{doc_text}",
        "ask": f"Based on this document:\n\n{doc_text}\n\nAnswer this question: {req.question}",
    }
    prompt = prompts.get(req.action)
    if not prompt:
        raise HTTPException(400, "Invalid action")

    if not settings.OPENAI_API_KEY:
        # Fallback: simple extractive summary without API
        sentences = [s.strip() for s in doc_text.replace("\n", ". ").split(".") if s.strip()]
        if req.action == "summarize":
            return AIResponse(result=". ".join(sentences[:3]) + "." if sentences else "No content to summarize.")
        elif req.action == "action_items":
            return AIResponse(result="• " + "\n• ".join(sentences[:5]) if sentences else "No action items found.")
        else:
            return AIResponse(result=f"AI API key not configured. Document preview: {doc_text[:500]}")

    try:
        async with httpx.AsyncClient() as client:
            resp = await client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {settings.OPENAI_API_KEY}"},
                json={"model": "gpt-3.5-turbo", "messages": [{"role": "user", "content": prompt}], "max_tokens": 500},
                timeout=30,
            )
            data = resp.json()
            return AIResponse(result=data["choices"][0]["message"]["content"])
    except Exception as e:
        return AIResponse(result=f"AI service error: {str(e)}")
