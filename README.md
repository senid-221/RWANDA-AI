# Rwanda AI Studio 🇷🇼

An AI-powered development workspace designed around the needs of Rwanda and the wider region.

## Current foundation

- React + TypeScript + Vite frontend
- Dark violet IDE-inspired workspace and responsive layout
- Monaco code editor and workspace navigation
- Express API with health check, input validation, rate limiting, CORS and security headers
- Google Gemini integration through the official Gemini Interactions REST API
- Stateful multi-turn conversations using `previous_interaction_id`
- Kinyarwanda-first system instructions with English and French support

## Local development

Requirements: Node.js 20 or newer.

```bash
npm install
cp .env.example .env
npm run dev
```

The Vite frontend runs on port 5173 and proxies `/api` requests to the API server on port 3001.

## Configure Google Gemini

1. Create or select a project in Google AI Studio.
2. Create a Gemini API key in Google AI Studio.
3. Add the key to the server environment as `GEMINI_API_KEY`.
4. Optionally set `GEMINI_MODEL` (default: `gemini-3.8-flash`).

Never put the key in browser code or use a `VITE_` prefix. Never commit `.env`.

Official references:
- Gemini Interactions API: https://ai.google.dev/gemini-api/docs/interactions
- Google Gen AI SDK and API overview: https://googleapis.github.io/js-genai/

## Production deployment (Render)

- Build command: `npm install && npm run build`
- Start command: `npm start`
- Add `GEMINI_API_KEY`, `GEMINI_MODEL` and `CORS_ORIGIN` as Render environment variables.
- The Express server serves the built frontend from `dist` and exposes the API under `/api`.

## API

- `GET /api/health` — service status, provider, model and key configuration status (never returns the key).
- `POST /api/chat` — sends the latest user message to Gemini and continues the conversation using its interaction ID.

Example request:

```json
{
  "messages": [{ "role": "user", "content": "Muraho Rwanda AI" }],
  "previousInteractionId": null
}
```

## Roadmap

1. Agent runtime with approval-gated tools and isolated execution.
2. Project/file workspace APIs and sandboxed terminal.
3. PostgreSQL persistence, accounts and project history.
4. GitHub integration and deployment workflows.
5. Kinyarwanda-first retrieval, document understanding and voice.
6. Rwanda-focused knowledge connectors for education, agriculture, health, business and public information.

## Security principles

- Gemini API keys stay on the server.
- Terminal commands, file writes, deployments and external actions must require explicit approval.
- Project execution must use isolated, disposable sandboxes.
- Keep audit logs and configurable data retention.
- Clearly label AI-generated output and high-impact information.

## Status

Gemini chat integration is implemented in the API and UI. A valid Google AI Studio API key must be configured in the deployment environment before live Gemini responses work. Authentication, database persistence, full coding-agent tools, sandboxed terminal, and external integrations are still pending.
