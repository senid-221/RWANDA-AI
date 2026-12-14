# Rwanda AI Studio 🇷🇼

An AI-powered development workspace designed around the needs of Rwanda and the wider region.

## Current foundation

- React + TypeScript + Vite frontend
- Dark violet IDE-inspired workspace and responsive layout
- Monaco code editor and workspace navigation
- AI assistant connected to a server-side chat API
- Express API with health check, request validation, rate limiting, CORS and security headers
- OpenAI-compatible provider configuration (API key remains server-side)
- Kinyarwanda-first assistant instructions with English and French support

## Local development

Requirements: Node.js 20 or newer.

```bash
npm install
cp .env.example .env
npm run dev
```

The Vite frontend runs on port 5173 and proxies `/api` requests to the API server on port 3001.

## Configure an AI provider

Set these values in the server environment or local `.env` file:

- `AI_API_KEY`: secret provider key
- `AI_BASE_URL`: OpenAI-compatible API base URL (default: `https://api.openai.com/v1`)
- `AI_MODEL`: model identifier (default: `gpt-4o-mini`)
- `CORS_ORIGIN`: allowed frontend origins, comma-separated

Never use a `VITE_` prefix for secret values. Do not commit `.env`.

## Production deployment (Render)

- Build command: `npm install && npm run build`
- Start command: `npm start`
- Add `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` and `CORS_ORIGIN` as Render environment variables.
- The Express server serves the built frontend from `dist` and exposes the API under `/api`.

## API

- `GET /api/health` — service status and whether the AI provider is configured.
- `POST /api/chat` — sends conversation messages to the configured OpenAI-compatible chat-completions endpoint.

## Architecture roadmap

1. Agent runtime with approval-gated tools and isolated execution.
2. Project/file workspace APIs and sandboxed terminal.
3. PostgreSQL persistence, accounts and project history.
4. GitHub integration and deployment workflows.
5. Kinyarwanda-first retrieval, document understanding and voice.
6. Rwanda-focused knowledge connectors for education, agriculture, health, business and public information.

## Security principles

- Provider API keys stay on the server.
- Terminal commands, file writes, deployments and external actions must require explicit approval.
- Project execution must use isolated, disposable sandboxes.
- Keep audit logs and configurable data retention.
- Clearly label AI-generated output and high-impact information.

## Status

The first frontend and AI gateway foundation are committed. Authentication, database persistence, full coding-agent tools, sandboxed terminal, and external integrations are not yet implemented.
