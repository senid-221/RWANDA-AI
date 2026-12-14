# Rwanda AI Studio 🇷🇼

An AI-powered development workspace designed around the needs of Rwanda and the wider region.

## Current foundation

- React + TypeScript + Vite frontend with the purple IDE-inspired design.
- Monaco code editor and per-browser virtual workspace.
- Google Gemini Interactions API integration.
- Multi-turn Gemini coding-agent loop with function calling.
- Agent tools: list workspace files, read workspace files, and propose file writes.
- File edits are never applied by the model directly: users must approve or reject each proposal.
- Explicit editor save and user-triggered file creation.
- Express API with request validation, rate limiting, CORS and security headers.
- Optional Neon/PostgreSQL persistence for workspace files.
- E2B isolated cloud terminal with a command allowlist, workspace file sync and execution timeouts.

## Local development

Requirements: Node.js 20 or newer.

```bash
npm install
cp .env.example .env
npm run dev
```

The Vite frontend runs on port 5173 and proxies `/api` requests to the API server on port 3001.

## Configure Google Gemini

1. Create a project and API key in Google AI Studio.
2. Set `GEMINI_API_KEY` in the server environment.
3. Optionally set `GEMINI_MODEL` (default: `gemini-3.8-flash`).

Never put the key in browser code or use a `VITE_` prefix. Never commit `.env`.

Official references:
- [Gemini Interactions API](https://ai.google.dev/gemini-api/docs/interactions)
- [Interactions API function calling](https://docs.cloud.google.com/gemini/platform/models/capabilities/interactions/developer-guide)

## Production deployment (Render)

- Build command: `npm install && npm run build`
- Start command: `npm start`
- Add `GEMINI_API_KEY`, `GEMINI_MODEL`, `CORS_ORIGIN`, `DATABASE_URL` (Neon connection string) and `E2B_API_KEY` (E2B sandbox key) as Render environment variables. Neon and E2B are required for persistent storage and the isolated terminal respectively.
- Express serves the built frontend from `dist` and exposes the API under `/api`.

## API routes

- `GET /api/health` — service, model and provider-key configuration status.
- `POST /api/agent/run` — Gemini coding-agent loop and approved tool registry.
- `GET /api/workspace` — list virtual workspace files and pending proposals.
- `GET /api/workspace/file?path=...` — read a workspace file.
- `POST /api/workspace/create` — create a blank file from an explicit user action.
- `PUT /api/workspace/file` — save editor contents.
- `POST /api/workspace/approve` — approve and apply a proposed file write.
- `POST /api/workspace/reject` — reject a proposed file write.
- `POST /api/workspace/run` — run an allowlisted command inside an E2B isolated cloud sandbox.

## Safety and current limitations

- The Gemini model can only call the three declared workspace tools. It cannot run shell commands or access arbitrary files.
- File writes requested by the model are staged as proposals and require explicit user approval.
- Workspace files persist in PostgreSQL when `DATABASE_URL` is configured; without it they remain in server memory.
- Pending AI proposals and live E2B sandbox sessions are temporary and reset when the server restarts or the sandbox expires.
- The workspace is a prototype, not yet a production multi-user environment. Authentication, durable per-user storage, audit history, and stronger tenant isolation must be implemented before handling private or sensitive projects.
- The terminal executes only a restricted command allowlist inside E2B cloud sandboxes. It is not a host-server shell; package scripts and user code still require review.
- GitHub repository write access, deployment automation, and external integrations are planned but not enabled.

## Roadmap

1. Authentication and verified per-user workspace ownership (PostgreSQL).
2. Isolated disposable execution sandbox with command allowlists and time/resource limits.
3. GitHub integration with explicit confirmation before pushes or pull requests.
4. Test, lint and diagnostics tools.
5. Rwanda-focused retrieval for education, agriculture, health, business and verified public information.
6. Voice and multilingual document understanding.

