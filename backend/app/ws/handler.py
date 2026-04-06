"""
WebSocket handler for real-time document collaboration.

Protocol:
- Client connects to /ws/{document_id}?token=<jwt>
- Server authenticates via JWT
- Messages are JSON with a "type" field

Message types (client -> server):
  - doc:update     { type, content, title? }     Content update
  - cursor:move    { type, cursor }              Cursor position
  - presence:ping  { type }                      Keep-alive

Message types (server -> client):
  - doc:sync       { type, content, title }      Full doc state on join
  - doc:updated    { type, content, title, userId, username }
  - cursor:moved   { type, userId, username, cursor }
  - presence:join  { type, userId, username, activeUsers[] }
  - presence:leave { type, userId, activeUsers[] }
  - error          { type, message }
"""

import json
import asyncio
from datetime import datetime
from uuid import UUID
from typing import Dict, Set
from dataclasses import dataclass, field

from fastapi import WebSocket, WebSocketDisconnect
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session
from app.core.auth import decode_token
from app.models.models import User, Document


@dataclass
class ConnectedUser:
    user_id: str
    username: str
    websocket: WebSocket
    cursor: dict = field(default_factory=dict)


class DocumentRoom:
    """Manages all connections for a single document."""

    def __init__(self, document_id: str):
        self.document_id = document_id
        self.connections: Dict[str, ConnectedUser] = {}  # user_id -> ConnectedUser
        self._save_lock = asyncio.Lock()
        self._debounce_task: asyncio.Task | None = None
        self._pending_content: dict | None = None
        self._pending_title: str | None = None
        self._pending_user_id: str | None = None

    @property
    def active_users(self) -> list:
        return [{"userId": u.user_id, "username": u.username} for u in self.connections.values()]

    async def add(self, user: ConnectedUser):
        self.connections[user.user_id] = user
        # Send current doc state
        async with async_session() as db:
            result = await db.execute(select(Document).where(Document.id == UUID(self.document_id)))
            doc = result.scalar_one_or_none()
            if doc:
                await user.websocket.send_json({
                    "type": "doc:sync",
                    "content": doc.content,
                    "title": doc.title,
                })
        # Broadcast join
        await self.broadcast({
            "type": "presence:join",
            "userId": user.user_id,
            "username": user.username,
            "activeUsers": self.active_users,
        })

    async def remove(self, user_id: str):
        self.connections.pop(user_id, None)
        await self.broadcast({
            "type": "presence:leave",
            "userId": user_id,
            "activeUsers": self.active_users,
        })

    async def broadcast(self, message: dict, exclude: str | None = None):
        dead = []
        for uid, conn in self.connections.items():
            if uid == exclude:
                continue
            try:
                await conn.websocket.send_json(message)
            except Exception:
                dead.append(uid)
        for uid in dead:
            self.connections.pop(uid, None)

    async def handle_update(self, user: ConnectedUser, content: dict, title: str | None):
        """Broadcast update to others and debounce-save to DB."""
        await self.broadcast({
            "type": "doc:updated",
            "content": content,
            "title": title,
            "userId": user.user_id,
            "username": user.username,
        }, exclude=user.user_id)

        # Debounced save (1.5s after last update)
        self._pending_content = content
        self._pending_title = title
        self._pending_user_id = user.user_id
        if self._debounce_task and not self._debounce_task.done():
            self._debounce_task.cancel()
        self._debounce_task = asyncio.create_task(self._debounced_save())

    async def _debounced_save(self):
        await asyncio.sleep(1.5)
        async with self._save_lock:
            if self._pending_content is None:
                return
            async with async_session() as db:
                result = await db.execute(select(Document).where(Document.id == UUID(self.document_id)))
                doc = result.scalar_one_or_none()
                if doc:
                    doc.content = self._pending_content
                    if self._pending_title:
                        doc.title = self._pending_title
                    doc.updated_at = datetime.utcnow()
                    await db.commit()
            self._pending_content = None

    async def handle_cursor(self, user: ConnectedUser, cursor: dict):
        user.cursor = cursor
        await self.broadcast({
            "type": "cursor:moved",
            "userId": user.user_id,
            "username": user.username,
            "cursor": cursor,
        }, exclude=user.user_id)


class RoomManager:
    """Singleton managing all document rooms."""

    def __init__(self):
        self.rooms: Dict[str, DocumentRoom] = {}

    def get_room(self, document_id: str) -> DocumentRoom:
        if document_id not in self.rooms:
            self.rooms[document_id] = DocumentRoom(document_id)
        return self.rooms[document_id]

    def cleanup_room(self, document_id: str):
        room = self.rooms.get(document_id)
        if room and not room.connections:
            del self.rooms[document_id]


room_manager = RoomManager()


async def websocket_endpoint(websocket: WebSocket, document_id: str):
    """Main WebSocket handler."""
    token = websocket.query_params.get("token")
    if not token:
        await websocket.close(code=4001, reason="Missing token")
        return

    payload = decode_token(token)
    if not payload:
        await websocket.close(code=4001, reason="Invalid token")
        return

    user_id = payload.get("sub")
    async with async_session() as db:
        result = await db.execute(select(User).where(User.id == UUID(user_id)))
        user_record = result.scalar_one_or_none()
        if not user_record:
            await websocket.close(code=4001, reason="User not found")
            return
        username = user_record.username

    await websocket.accept()
    room = room_manager.get_room(document_id)
    connected_user = ConnectedUser(user_id=user_id, username=username, websocket=websocket)
    await room.add(connected_user)

    try:
        while True:
            raw = await websocket.receive_text()
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                await websocket.send_json({"type": "error", "message": "Invalid JSON"})
                continue

            msg_type = msg.get("type")
            if msg_type == "doc:update":
                await room.handle_update(connected_user, msg.get("content", {}), msg.get("title"))
            elif msg_type == "cursor:move":
                await room.handle_cursor(connected_user, msg.get("cursor", {}))
            elif msg_type == "presence:ping":
                pass  # connection is alive
            else:
                await websocket.send_json({"type": "error", "message": f"Unknown type: {msg_type}"})
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        await room.remove(user_id)
        room_manager.cleanup_room(document_id)
