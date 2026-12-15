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
- Neon/PostgreSQL persistence for user accounts, sessions, workspace ownership and workspace files.
- Google OAuth sign-in with verified email, secure HttpOnly session cookies, and per-account workspace isolation.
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
- Add `GEMINI_API_KEY`, `GEMINI_MODEL`, `CORS_ORIGIN`, `DATABASE_URL` (Neon connection string), `E2B_API_KEY` (E2B sandbox key), `ZHIPU_API_KEY` (NovelTTS provider key), `MODULE_UPLOAD_DIR` (optional temporary video upload directory), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` as Render environment variables.
- In Google Cloud Console, configure an OAuth 2.0 Web application client. Add the exact `GOOGLE_REDIRECT_URI` value to Authorized redirect URIs. Neon and E2B are required for persistent storage and the isolated terminal respectively.
- Express serves the built frontend from `dist` and exposes the API under `/api`.

## Integrated HelloQoder modules

The authenticated Modules workspace brings six HelloQoder capabilities into the existing Rwanda AI Studio account and navigation:

verify/mindmates-neon-memory
- **MindMates** — Gemini emotional-support companion with cautious, non-diagnostic guidance and crisis-aware responses. Includes Neon-backed, per-account long-term memory extraction, vector retrieval when pgvector is available (keyword fallback otherwise), session summaries, and user controls to review or clear saved memories. Includes a per-account Neon knowledge base: documents are split into overlapping chunks and retrieved with Gemini embeddings (`gemini-embedding-001`) with Neon pgvector cosine similarity when the vector extension is available; PostgreSQL full-text search remains the fallback. New documents are embedded during ingestion when semantic search is available. Add documents from the MindMates module; each account can only access its own sources.
- **Glimmer** — Gemini task-planning agent. The original desktop automation code requires a local desktop runtime; the hosted module explicitly operates in planning-only mode until that separate trusted desktop agent is connected.
=======
- **MindMates** — Gemini emotional-support companion with cautious, non-diagnostic guidance and crisis-aware responses. Includes a per-account Neon knowledge base: documents are split into overlapping chunks and retrieved with Gemini embeddings (`gemini-embedding-001`) with Neon pgvector cosine similarity when the vector extension is available; PostgreSQL full-text search remains the fallback. New documents are embedded during ingestion when semantic search is available. Add documents from the MindMates module; each account can only access its own sources.
- **Glimmer** — Windows local desktop agent based on the uploaded Glimmer workflow. A signed-in user generates a one-time pairing code in the dashboard, pairs the Windows runner, submits desktop tasks, and receives action history plus a final screenshot. The local runner makes outbound HTTPS polling requests; no inbound PC port is exposed. The older `/api/modules/glimmer/chat` endpoint remains planning-only.
main
- **BatchClip** — authenticated video upload and asset listing. Uploads are temporary on Render; video transcoding requires FFmpeg to be installed in the deployment image.
- **CartService** — Neon-backed, per-user shopping carts and item management.
- **NovelTTS** — Zhipu GLM-TTS audio generation through a server-side provider key.
- **EPUB Tools** — server-side EPUB spine extraction and chapter detection, with a 15 MB upload limit.

Set `ZHIPU_API_KEY` for NovelTTS. `MODULE_UPLOAD_DIR` defaults to `/tmp/rwanda-ai-batchclip`. Do not commit provider credentials. Video uploads on Render's local filesystem are ephemeral; use object storage before production use. The integrated EPUB converter returns extracted text and chapter metadata; it does not yet export a downloadable ZIP of chapter files. The original projects' desktop GUI automation, full BatchClip editing timeline, voice cloning, and .NET-specific workflows remain separate runtime work and are not represented as complete hosted features.

## API routes

- `GET /api/health` — service, model and provider-key configuration status.
- `GET /api/auth/me` — current signed-in account.
- `GET /api/auth/google` and `GET /api/auth/google/callback` — Google OAuth sign-in.
- `POST /api/auth/logout` — revoke current session.
- `POST /api/agent/run` — Gemini coding-agent loop and approved tool registry.
- `GET /api/workspace` — list virtual workspace files and pending proposals.
- `GET /api/workspace/file?path=...` — read a workspace file.
- `POST /api/workspace/create` — create a blank file from an explicit user action.
- `PUT /api/workspace/file` — save editor contents.
- `POST /api/workspace/approve` — approve and apply a proposed file write.
- `POST /api/workspace/reject` — reject a proposed file write.
- `POST /api/workspace/run` — run an allowlisted command inside an E2B isolated cloud sandbox.\n- `GET /api/modules/status` — provider readiness for the integrated modules.\n- `POST /api/modules/mindmates/chat` and `/api/modules/glimmer/chat` — authenticated Gemini-powered module chat/task planning.
verify/mindmates-neon-memory
- `GET /api/modules/mindmates/memory`, `DELETE /api/modules/mindmates/memory`, and `POST /api/modules/mindmates/memory/session` — per-account memory review, deletion, and session-summary storage.\n- `GET/POST /api/modules/cart`, `GET /api/modules/cart/:id`, `POST /api/modules/cart/:id/items`, `PATCH /api/modules/cart/:cartId/items/:itemId`, `DELETE /api/modules/cart/:cartId/items/:itemId`, and cart clear/merge routes — per-user cart management.\n- `POST /api/modules/epub/convert` — EPUB extraction and chapter detection.\n- `POST /api/modules/tts` — Zhipu GLM-TTS audio generation.\n- `POST /api/modules/batchclip/upload`, `GET /api/modules/batchclip/assets`, `POST /api/modules/batchclip/:id/process` — video upload, listing and optional FFmpeg transcode.
=======
- `POST /api/modules/glimmer/pair-code`, `GET /api/modules/glimmer/devices`, `DELETE /api/modules/glimmer/devices/:id`, `POST /api/modules/glimmer/tasks`, `GET /api/modules/glimmer/tasks` — signed-in user device pairing and desktop task management.
- `POST /api/glimmer/device/pair`, `GET /api/glimmer/device/next-task`, `POST /api/glimmer/device/tasks/:id/result` — Windows runner pairing, outbound task polling, and result upload using a revocable device bearer token.\n- `GET/POST /api/modules/cart`, `GET /api/modules/cart/:id`, `POST /api/modules/cart/:id/items`, `PATCH /api/modules/cart/:cartId/items/:itemId`, `DELETE /api/modules/cart/:cartId/items/:itemId`, and cart clear/merge routes — per-user cart management.\n- `POST /api/modules/epub/convert` — EPUB extraction and chapter detection.\n- `POST /api/modules/tts` — Zhipu GLM-TTS audio generation.\n- `POST /api/modules/batchclip/upload`, `GET /api/modules/batchclip/assets`, `POST /api/modules/batchclip/:id/process` — video upload, listing and optional FFmpeg transcode.
 main

## Safety and current limitations

- The Gemini model can only call the three declared workspace tools. It cannot run shell commands or access arbitrary files.
- File writes requested by the model are staged as proposals and require explicit user approval.
- Workspace files persist in PostgreSQL when `DATABASE_URL` is configured; without it they remain in server memory.
- Pending AI proposals and live E2B sandbox sessions are temporary and reset when the server restarts or the sandbox expires.
- Google OAuth sessions are stored as SHA-256 token hashes in Neon; session cookies are HttpOnly, SameSite=Lax and Secure in production. Workspace IDs are bound to the authenticated account and ownership is checked on every workspace/agent request.
- Add HTTPS and set the exact production callback URL. This is an initial account-isolation layer; conduct a security review and add audit history, CSRF protection for state-changing endpoints, account recovery and abuse monitoring before storing sensitive/private data.
- The terminal executes only a restricted command allowlist inside E2B cloud sandboxes. It is not a host-server shell; package scripts and user code still require review.
- GitHub repository write access, deployment automation, and external integrations are planned but not enabled.

## Roadmap

1. Authentication and verified per-user workspace ownership (PostgreSQL).
2. Isolated disposable execution sandbox with command allowlists and time/resource limits.
3. GitHub integration with explicit confirmation before pushes or pull requests.
4. Test, lint and diagnostics tools.
5. Rwanda-focused retrieval for education, agriculture, health, business and verified public information.
6. Voice and multilingual document understanding.



### MindMates document ingestion

MindMates Knowledge Base accepts plain text plus PDF, DOCX, and TXT uploads (12 MB maximum per file). The server extracts readable text, splits it into overlapping chunks, and stores it in the signed-in user's Neon knowledge base. When Gemini embeddings and Neon pgvector are available, chunks are embedded for semantic retrieval; otherwise the existing PostgreSQL full-text/keyword fallback is used. Scanned PDFs without an OCR text layer are not processed.


## Glimmer Windows local runtime

The repository includes `glimmer-windows/`, a Windows-only desktop runner based on the uploaded Glimmer workflow. It captures the local screen, sends the screenshot and task context to Gemini Vision through Google's OpenAI-compatible API, executes bounded mouse/keyboard/browser actions, and verifies the screen after each step. The Gemini key and paired-device token stay in the local `.env` file; never commit that file. The dashboard issues one-time pairing codes (10-minute expiry), stores only hashed device tokens in Neon, supports device revocation, and queues tasks per signed-in account. The Windows agent polls outbound over HTTPS and sends its action history and final screenshot back. No inbound port is opened on the PC. See [glimmer-windows/README.md](glimmer-windows/README.md) for setup and safety instructions. The end-to-end round trip still requires testing on a real Windows PC.
