# Real-Time Collaborative Workspace Platform

A production-grade collaborative workspace where multiple users can create, edit, and manage documents in real time — with live presence tracking, version history, role-based permissions, and AI-powered document analysis.

Built to demonstrate full-stack engineering depth: WebSocket-based real-time sync, conflict-aware state management, and backend-heavy features that go well beyond CRUD.

## Screenshots

### Rich Text Editor with AI Assistant
AI-powered document summarization and action item extraction directly in the editor sidebar.

![Editor with AI Panel](screenshots/editor-ai-panel.png)

### Real-Time Comments
Per-document comment threads with live updates across all connected users.

![Editor with Comments](screenshots/editor-comments.png)

### Workspace Management
Role-based workspace access with Owner/Editor/Viewer permissions.

![Workspace List](screenshots/workspace-list.png)

## Architecture

```
┌──────────────┐     WebSocket      ┌──────────────────┐
│   React +    │◄──────────────────►│   FastAPI         │
│   TipTap     │     REST API       │   Backend         │
│   Frontend   │◄──────────────────►│                   │
└──────────────┘                    └────────┬──────────┘
                                             │
                                    ┌────────┴──────────┐
                                    │                   │
                               ┌────▼────┐        ┌────▼────┐
                               │PostgreSQL│        │  Redis  │
                               │  (data)  │        │ (cache) │
                               └─────────┘        └─────────┘
```

## Features

### Real-Time Collaborative Editing
- WebSocket-based document sync across multiple concurrent users
- Debounced updates with cursor position preservation on remote edits
- Automatic reconnection with exponential backoff
- Presence system showing active users and connection status

### Document Management
- Rich text editor (TipTap/ProseMirror) with headings, lists, task lists, code blocks, highlights, blockquotes
- Immutable version history with one-click restore
- Per-workspace document organization

### Permissions & Access Control
- Role-based access: Owner / Editor / Viewer
- Permission checks enforced at both REST API and WebSocket layers
- Workspace member invitation system

### Comments
- Per-document threaded comments
- Real-time comment feed in the editor sidebar

### AI Assistant
- Document summarization
- Action item extraction
- Free-form Q&A against document content
- Works with OpenAI API or falls back to extractive summary without an API key

## Tech Stack

| Layer       | Technology                                       |
|-------------|--------------------------------------------------|
| Frontend    | React 18, TypeScript, TipTap, Tailwind CSS, Zustand |
| Backend     | FastAPI, SQLAlchemy (async), Pydantic v2         |
| Real-time   | Native WebSockets (FastAPI)                      |
| Database    | PostgreSQL 16                                    |
| Cache       | Redis 7                                          |
| Infra       | Docker, Docker Compose                           |
| AI          | OpenAI GPT-3.5 (optional)                        |

## Quick Start

### Prerequisites
- Docker Desktop (running)
- Git

### Run

```bash
git clone https://github.com/<your-username>/realtime-collab-workspace.git
cd realtime-collab-workspace
cp .env.example .env
docker compose up --build
```

- **Frontend**: http://localhost:3000
- **Backend API**: http://localhost:8000
- **API Docs**: http://localhost:8000/docs

> **Note**: If port 5432 is already in use by a local PostgreSQL instance, change the db port mapping in `docker-compose.yml` from `"5432:5432"` to `"5433:5432"`. The backend connects internally so no other changes are needed.

### Test Real-Time Collaboration

1. Open http://localhost:3000 in two browser windows (one regular + one incognito)
2. Register two different accounts
3. Create a workspace with account A, invite account B by email
4. Open the same document in both windows
5. Type in one window — watch it appear live in the other

### Enable AI Features (Optional)

Add your OpenAI API key to `.env`:
```
OPENAI_API_KEY=sk-...
```
Restart the backend. AI features work without a key using extractive fallback.

## API Endpoints

| Method | Endpoint                                    | Description                |
|--------|---------------------------------------------|----------------------------|
| POST   | `/api/auth/register`                        | Create account             |
| POST   | `/api/auth/login`                           | Sign in (OAuth2 form)      |
| GET    | `/api/auth/me`                              | Current user               |
| GET    | `/api/workspaces`                           | List workspaces            |
| POST   | `/api/workspaces`                           | Create workspace           |
| POST   | `/api/workspaces/{id}/members`              | Invite member              |
| GET    | `/api/workspaces/{id}/documents`            | List documents             |
| POST   | `/api/workspaces/{id}/documents`            | Create document            |
| GET    | `/api/documents/{id}`                       | Get document               |
| PUT    | `/api/documents/{id}`                       | Update document            |
| GET    | `/api/documents/{id}/versions`              | Version history            |
| POST   | `/api/documents/{id}/versions/{vid}/restore`| Restore version            |
| GET    | `/api/documents/{id}/comments`              | List comments              |
| POST   | `/api/documents/{id}/comments`              | Add comment                |
| POST   | `/api/ai/documents/{id}`                    | AI action                  |
| WS     | `/ws/{document_id}?token=<jwt>`             | Real-time collaboration    |

## WebSocket Protocol

### Client → Server
| Type             | Payload                        | Description          |
|------------------|--------------------------------|----------------------|
| `doc:update`     | `{ content, title? }`         | Send edit            |
| `cursor:move`    | `{ cursor: { pos, ... } }`   | Cursor position      |
| `presence:ping`  | `{}`                          | Keep-alive           |

### Server → Client
| Type              | Payload                                  | Description            |
|-------------------|------------------------------------------|------------------------|
| `doc:sync`        | `{ content, title }`                    | Full state on join     |
| `doc:updated`     | `{ content, title, userId, username }`  | Remote edit            |
| `cursor:moved`    | `{ userId, username, cursor }`          | Remote cursor          |
| `presence:join`   | `{ userId, username, activeUsers[] }`   | User joined            |
| `presence:leave`  | `{ userId, activeUsers[] }`             | User left              |

## Project Structure

```
├── backend/
│   ├── app/
│   │   ├── api/          # REST endpoints (auth, workspaces, AI)
│   │   ├── core/         # Config, database, auth utilities
│   │   ├── models/       # SQLAlchemy models
│   │   └── ws/           # WebSocket handler + room manager
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/   # React pages + editor
│   │   ├── hooks/        # useCollabSocket
│   │   └── utils/        # API client, Zustand store
│   ├── Dockerfile
│   └── package.json
├── docker-compose.yml
└── README.md
```

## Design Decisions

- **Debounced WebSocket saves**: Edits broadcast instantly to peers but persist to PostgreSQL with a 1.5s debounce to reduce write load
- **Version-on-write**: Every API-level save creates an immutable version snapshot before applying the update, enabling full audit trail and restore
- **Room-based connection model**: Each document has a `DocumentRoom` that manages connected users, broadcasts, and debounced persistence — isolating state per document
- **Permission enforcement at two layers**: REST endpoints and WebSocket connections both verify workspace membership and role, preventing privilege escalation
- **AI as a feature, not the product**: AI summarization and Q&A enhance the workspace without making it "just another AI app"
