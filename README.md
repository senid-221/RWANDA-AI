# Rwanda AI Studio 🇷🇼

An AI-powered development workspace designed around the needs of Rwanda and the wider region.

## Current foundation

- React + TypeScript + Vite frontend
- Dark violet IDE-inspired workspace
- File explorer and Monaco code editor
- AI assistant conversation panel (UI preview; provider/backend not connected yet)
- Terminal/status panel placeholders
- Responsive layout for desktop and mobile

## Run locally

```bash
npm install
npm run dev
```

## Architecture roadmap

1. AI gateway and provider abstraction (server-side secrets only)
2. Agent runtime with permission-gated tools
3. Project/file workspace APIs and isolated execution
4. PostgreSQL persistence and pgvector retrieval
5. GitHub integration and deployment workflows
6. Kinyarwanda-first UX, document understanding and voice interfaces
7. Rwanda-focused knowledge connectors for education, agriculture, health, business and public information

## Security principles

- Never expose provider API keys in browser code.
- Require user approval for terminal commands, file writes, deployments and external actions.
- Isolate project execution in disposable sandboxes.
- Keep audit logs and make data retention configurable.
- Clearly label AI-generated output and high-stakes information.

## Status

This repository currently contains the first frontend foundation. Live AI responses, authentication, database persistence, terminal execution and external integrations are not yet connected.
