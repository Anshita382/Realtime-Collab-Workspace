from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from pydantic import BaseModel
from typing import Optional
from datetime import datetime
from uuid import UUID
from app.core.database import get_db
from app.core.auth import get_current_user
from app.models.models import User, Workspace, WorkspaceMember, Document, DocumentVersion, Comment, Role

router = APIRouter(prefix="/api", tags=["workspaces"])


# --- Schemas ---
class WorkspaceCreate(BaseModel):
    name: str

class WorkspaceOut(BaseModel):
    id: str; name: str; role: str; created_at: datetime
    class Config:
        from_attributes = True

class DocCreate(BaseModel):
    title: str = "Untitled"

class DocUpdate(BaseModel):
    title: Optional[str] = None
    content: Optional[dict] = None

class DocOut(BaseModel):
    id: str; title: str; content: dict; workspace_id: str
    created_at: datetime; updated_at: datetime
    class Config:
        from_attributes = True

class VersionOut(BaseModel):
    id: str; version_number: int; title: str; content: dict
    created_by: str; created_at: datetime

class CommentCreate(BaseModel):
    content: str

class CommentOut(BaseModel):
    id: str; content: str; user_id: str; username: str; created_at: datetime

class MemberAdd(BaseModel):
    email: str
    role: str = "editor"


# --- Helpers ---
async def check_access(db: AsyncSession, workspace_id: UUID, user_id: UUID, min_role: Role = Role.VIEWER):
    ws = await db.execute(select(Workspace).where(Workspace.id == workspace_id))
    workspace = ws.scalar_one_or_none()
    if not workspace:
        raise HTTPException(404, "Workspace not found")
    if workspace.owner_id == user_id:
        return workspace, Role.OWNER
    mem = await db.execute(
        select(WorkspaceMember).where(
            WorkspaceMember.workspace_id == workspace_id,
            WorkspaceMember.user_id == user_id
        )
    )
    member = mem.scalar_one_or_none()
    if not member:
        raise HTTPException(403, "Not a member")
    role_order = {Role.VIEWER: 0, Role.EDITOR: 1, Role.OWNER: 2}
    if role_order.get(member.role, 0) < role_order.get(min_role, 0):
        raise HTTPException(403, "Insufficient permissions")
    return workspace, member.role


# --- Workspace endpoints ---
@router.post("/workspaces", response_model=WorkspaceOut)
async def create_workspace(req: WorkspaceCreate, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    ws = Workspace(name=req.name, owner_id=user.id)
    db.add(ws)
    await db.commit()
    await db.refresh(ws)
    return WorkspaceOut(id=str(ws.id), name=ws.name, role="owner", created_at=ws.created_at)


@router.get("/workspaces")
async def list_workspaces(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    # Owned
    owned = await db.execute(select(Workspace).where(Workspace.owner_id == user.id))
    results = [WorkspaceOut(id=str(w.id), name=w.name, role="owner", created_at=w.created_at) for w in owned.scalars()]
    # Member
    memberships = await db.execute(
        select(Workspace, WorkspaceMember.role).join(WorkspaceMember).where(WorkspaceMember.user_id == user.id)
    )
    for w, role in memberships:
        results.append(WorkspaceOut(id=str(w.id), name=w.name, role=role.value, created_at=w.created_at))
    return results


@router.post("/workspaces/{workspace_id}/members")
async def add_member(workspace_id: UUID, req: MemberAdd, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    await check_access(db, workspace_id, user.id, Role.OWNER)
    target = await db.execute(select(User).where(User.email == req.email))
    target_user = target.scalar_one_or_none()
    if not target_user:
        raise HTTPException(404, "User not found")
    member = WorkspaceMember(workspace_id=workspace_id, user_id=target_user.id, role=Role(req.role))
    db.add(member)
    await db.commit()
    return {"status": "added"}


# --- Document endpoints ---
@router.post("/workspaces/{workspace_id}/documents", response_model=DocOut)
async def create_document(workspace_id: UUID, req: DocCreate, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    await check_access(db, workspace_id, user.id, Role.EDITOR)
    doc = Document(workspace_id=workspace_id, title=req.title, content={"type": "doc", "content": []}, created_by=user.id)
    db.add(doc)
    await db.commit()
    await db.refresh(doc)
    return DocOut(id=str(doc.id), title=doc.title, content=doc.content, workspace_id=str(doc.workspace_id),
                  created_at=doc.created_at, updated_at=doc.updated_at)


@router.get("/workspaces/{workspace_id}/documents")
async def list_documents(workspace_id: UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    await check_access(db, workspace_id, user.id)
    result = await db.execute(select(Document).where(Document.workspace_id == workspace_id).order_by(Document.updated_at.desc()))
    return [DocOut(id=str(d.id), title=d.title, content=d.content, workspace_id=str(d.workspace_id),
                   created_at=d.created_at, updated_at=d.updated_at) for d in result.scalars()]


@router.get("/documents/{doc_id}", response_model=DocOut)
async def get_document(doc_id: UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Document).where(Document.id == doc_id))
    doc = result.scalar_one_or_none()
    if not doc:
        raise HTTPException(404, "Document not found")
    await check_access(db, doc.workspace_id, user.id)
    return DocOut(id=str(doc.id), title=doc.title, content=doc.content, workspace_id=str(doc.workspace_id),
                  created_at=doc.created_at, updated_at=doc.updated_at)


@router.put("/documents/{doc_id}", response_model=DocOut)
async def update_document(doc_id: UUID, req: DocUpdate, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Document).where(Document.id == doc_id))
    doc = result.scalar_one_or_none()
    if not doc:
        raise HTTPException(404)
    await check_access(db, doc.workspace_id, user.id, Role.EDITOR)

    # Save version before update
    max_ver = await db.execute(
        select(func.coalesce(func.max(DocumentVersion.version_number), 0)).where(DocumentVersion.document_id == doc_id)
    )
    next_ver = max_ver.scalar() + 1
    version = DocumentVersion(document_id=doc_id, version_number=next_ver, content=doc.content, title=doc.title, created_by=user.id)
    db.add(version)

    if req.title is not None:
        doc.title = req.title
    if req.content is not None:
        doc.content = req.content
    doc.updated_at = datetime.utcnow()
    await db.commit()
    await db.refresh(doc)
    return DocOut(id=str(doc.id), title=doc.title, content=doc.content, workspace_id=str(doc.workspace_id),
                  created_at=doc.created_at, updated_at=doc.updated_at)


@router.get("/documents/{doc_id}/versions")
async def get_versions(doc_id: UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Document).where(Document.id == doc_id))
    doc = result.scalar_one_or_none()
    if not doc:
        raise HTTPException(404)
    await check_access(db, doc.workspace_id, user.id)
    versions = await db.execute(
        select(DocumentVersion).where(DocumentVersion.document_id == doc_id).order_by(DocumentVersion.version_number.desc())
    )
    return [VersionOut(id=str(v.id), version_number=v.version_number, title=v.title or "", content=v.content,
                       created_by=str(v.created_by), created_at=v.created_at) for v in versions.scalars()]


@router.post("/documents/{doc_id}/versions/{version_id}/restore", response_model=DocOut)
async def restore_version(doc_id: UUID, version_id: UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Document).where(Document.id == doc_id))
    doc = result.scalar_one_or_none()
    if not doc:
        raise HTTPException(404)
    await check_access(db, doc.workspace_id, user.id, Role.EDITOR)
    ver = await db.execute(select(DocumentVersion).where(DocumentVersion.id == version_id))
    version = ver.scalar_one_or_none()
    if not version:
        raise HTTPException(404)
    # Save current as version
    max_ver = await db.execute(
        select(func.coalesce(func.max(DocumentVersion.version_number), 0)).where(DocumentVersion.document_id == doc_id)
    )
    next_ver = max_ver.scalar() + 1
    db.add(DocumentVersion(document_id=doc_id, version_number=next_ver, content=doc.content, title=doc.title, created_by=user.id))
    doc.content = version.content
    doc.title = version.title or doc.title
    doc.updated_at = datetime.utcnow()
    await db.commit()
    await db.refresh(doc)
    return DocOut(id=str(doc.id), title=doc.title, content=doc.content, workspace_id=str(doc.workspace_id),
                  created_at=doc.created_at, updated_at=doc.updated_at)


# --- Comments ---
@router.post("/documents/{doc_id}/comments", response_model=CommentOut)
async def add_comment(doc_id: UUID, req: CommentCreate, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Document).where(Document.id == doc_id))
    doc = result.scalar_one_or_none()
    if not doc:
        raise HTTPException(404)
    await check_access(db, doc.workspace_id, user.id)
    comment = Comment(document_id=doc_id, user_id=user.id, content=req.content)
    db.add(comment)
    await db.commit()
    await db.refresh(comment)
    return CommentOut(id=str(comment.id), content=comment.content, user_id=str(user.id), username=user.username, created_at=comment.created_at)


@router.get("/documents/{doc_id}/comments")
async def get_comments(doc_id: UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Document).where(Document.id == doc_id))
    doc = result.scalar_one_or_none()
    if not doc:
        raise HTTPException(404)
    await check_access(db, doc.workspace_id, user.id)
    comments = await db.execute(
        select(Comment, User.username).join(User, Comment.user_id == User.id).where(Comment.document_id == doc_id).order_by(Comment.created_at)
    )
    return [CommentOut(id=str(c.id), content=c.content, user_id=str(c.user_id), username=uname, created_at=c.created_at)
            for c, uname in comments]
