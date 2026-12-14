import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import { resolve, posix } from 'node:path';
import { Pool } from 'pg';
import { Sandbox } from 'e2b';

type Workspace = Map<string, string>;
type Proposal = { id: string; path: string; content: string; createdAt: string };
const workspaces = new Map<string, Workspace>();
const proposals = new Map<string, Map<string, Proposal>>();
const db = process.env.DATABASE_URL ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_URL.includes('neon.tech') ? { rejectUnauthorized: false } : undefined, max: 5 }) : null;
const sandboxes = new Map<string, { sandbox: InstanceType<typeof Sandbox>; expiresAt: number }>();
let dbReady: Promise<void> | null = null;
async function ensureDatabase() {
  if (!db) return;
  if (!dbReady) dbReady = (async () => { await db.query("CREATE TABLE IF NOT EXISTS workspace_files (workspace_id UUID NOT NULL, path TEXT NOT NULL, content TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (workspace_id, path))"); })();
  await dbReady;
}
async function persistFile(workspaceId: string, path: string, content: string) {
  if (!db) return;
  await ensureDatabase();
  await db!.query('INSERT INTO workspace_files (workspace_id, path, content) VALUES ($1, $2, $3) ON CONFLICT (workspace_id, path) DO UPDATE SET content = EXCLUDED.content, updated_at = NOW()', [workspaceId, path, content]);
}
async function hydrateWorkspace(workspaceId: string) {
  if (!db) return;
  await ensureDatabase();
  const result = await db.query('SELECT path, content FROM workspace_files WHERE workspace_id = $1', [workspaceId]);
  if (result.rows.length) { const workspace = getWorkspace(workspaceId); workspace.clear(); for (const row of result.rows) workspace.set(row.path, row.content); }
  else { const workspace = getWorkspace(workspaceId); for (const [path, content] of workspace) await persistFile(workspaceId, path, content); }
}
const MAX_FILE_CHARS = 64_000;
const GEMINI_API_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';

function validWorkspaceId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);
}
function getWorkspace(id: string): Workspace {
  let workspace = workspaces.get(id);
  if (!workspace) {
    workspace = new Map<string, string>([
      ['main.ts', '// Murakaza neza muri Rwanda AI Studio\nexport function helloRwanda() {\n  return "Muraho Rwanda! 🇷🇼";\n}\n'],
      ['README.md', '# Rwanda AI project\n\nA starter application built in Rwanda AI Studio.\n\nRun locally: npm install, npm run dev. Build: npm run build.\n'],
      ['package.json', JSON.stringify({ name: 'rwanda-ai-project', private: true, version: '1.0.0', type: 'module', scripts: { dev: 'vite --host 0.0.0.0', build: 'tsc -b && vite build', preview: 'vite preview --host 0.0.0.0' }, dependencies: { '@vitejs/plugin-react': '^4.3.4', vite: '^6.0.7', typescript: '~5.6.2', react: '^18.3.1', 'react-dom': '^18.3.1', 'lucide-react': '^0.468.0' } }, null, 2) + '\n'],
      ['index.html', '<!doctype html>\n<html lang="rw"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>My Rwanda AI App</title></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>\n'],
      ['src/main.tsx', 'import React from "react";\nimport ReactDOM from "react-dom/client";\nimport App from "./App";\nimport "./styles.css";\nReactDOM.createRoot(document.getElementById("root")!).render(<React.StrictMode><App /></React.StrictMode>);\n'],
      ['src/App.tsx', 'export default function App() { return <main><h1>Muraho Rwanda! 🇷🇼</h1><p>Wahinduye igitekerezo cyawe application yawe ya mbere.</p></main>; }\n'],
      ['src/styles.css', 'body{margin:0;font-family:system-ui,sans-serif;background:#0b0918;color:#f4f0ff}main{max-width:900px;margin:12vh auto;padding:32px}h1{color:#b99aff}\n'],
      ['tsconfig.json', JSON.stringify({ compilerOptions: { target: 'ES2020', lib: ['ES2020', 'DOM', 'DOM.Iterable'], module: 'ESNext', skipLibCheck: true, moduleResolution: 'Bundler', allowImportingTsExtensions: true, resolveJsonModule: true, isolatedModules: true, noEmit: true, jsx: 'react-jsx', strict: true }, include: ['src'] }, null, 2) + '\n'],
      ['vite.config.ts', 'import { defineConfig } from "vite";\nimport react from "@vitejs/plugin-react";\nexport default defineConfig({ plugins: [react()] });\n'],
    ]);
    workspaces.set(id, workspace);
    proposals.set(id, new Map());
  }
  return workspace;
}
function safePath(input: unknown): string {
  if (typeof input !== 'string' || !input.trim() || input.length > 180) throw new Error('File path must be a non-empty relative path under 180 characters.');
  const normalized = posix.normalize(input.replace(/\\/g, '/')).replace(/^\.\//, '');
  if (normalized === '.' || normalized.startsWith('/') || normalized === '..' || normalized.startsWith('../') || normalized.split('/').some(part => !part || part === '..' || part === '.')) {
    throw new Error('That file path is not allowed. Use a relative path inside the workspace.');
  }
  return normalized;
}

const app = express();
const port = Number(process.env.PORT || 3001);
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',').map(value => value.trim());
app.disable('x-powered-by');
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin(origin, callback) { if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) return callback(null, true); return callback(new Error('Origin not allowed by CORS')); } }));
app.use(express.json({ limit: '1mb' }));
app.use('/api/', rateLimit({ windowMs: 60_000, limit: 45, standardHeaders: 'draft-7', legacyHeaders: false }));

app.get('/api/health', (_req, res) => res.json({
  status: 'ok', service: 'rwanda-ai-api', provider: 'Google Gemini', model: GEMINI_MODEL,
  agentTools: ['list_workspace_files', 'read_workspace_file', 'propose_file_write', 'code_execution', 'google_search'],
  timestamp: new Date().toISOString(), aiConfigured: Boolean(process.env.GEMINI_API_KEY), sandboxConfigured: Boolean(process.env.E2B_API_KEY), databaseConfigured: Boolean(process.env.DATABASE_URL),
}));

app.use(['/api/workspace', '/api/agent'], async (req, res, next) => {
  const id = req.header('x-workspace-id');
  if (!validWorkspaceId(id)) return res.status(400).json({ error: 'A valid workspace ID is required.' });
  (req as express.Request & { workspaceId?: string }).workspaceId = id;
  try { await hydrateWorkspace(id); getWorkspace(id); next(); } catch (error) { console.error('Workspace database error', error); res.status(503).json({ error: 'Workspace storage is unavailable. Check DATABASE_URL.' }); }
});

app.get('/api/workspace', (req, res) => {
  const id = (req as express.Request & { workspaceId: string }).workspaceId;
  const workspace = getWorkspace(id);
  const pending = [...(proposals.get(id)?.values() || [])].map(({ id: proposalId, path, createdAt }) => ({ id: proposalId, path, createdAt }));
  res.json({ files: [...workspace.keys()].sort(), proposals: pending });
});
app.post('/api/workspace/create', async (req, res) => {
  const id = (req as express.Request & { workspaceId: string }).workspaceId;
  try {
    const path = safePath(req.body?.path);
    if (getWorkspace(id).has(path)) return res.status(409).json({ error: 'A file with that path already exists.' });
    if (getWorkspace(id).size >= 200) return res.status(409).json({ error: 'Workspace file limit reached.' });
    getWorkspace(id).set(path, '');
    await persistFile(id, path, '');
    return res.status(201).json({ created: true, path });
  } catch (error) { return res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid file path.' }); }
});
app.get('/api/workspace/file', (req, res) => {
  try {
    const id = (req as express.Request & { workspaceId: string }).workspaceId;
    const path = safePath(req.query.path);
    const content = getWorkspace(id).get(path);
    if (content === undefined) return res.status(404).json({ error: 'File not found in this workspace.' });
    return res.json({ path, content });
  } catch (error) { return res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid file path.' }); }
});
app.put('/api/workspace/file', async (req, res) => {
  const id = (req as express.Request & { workspaceId: string }).workspaceId;
  try {
    const path = safePath(req.body?.path);
    if (typeof req.body?.content !== 'string' || req.body.content.length > MAX_FILE_CHARS) return res.status(400).json({ error: 'File content must be text under 64,000 characters.' });
    if (!getWorkspace(id).has(path)) return res.status(404).json({ error: 'File not found. Create it first.' });
    getWorkspace(id).set(path, req.body.content);
    await persistFile(id, path, req.body.content);
    return res.json({ saved: true, path });
  } catch (error) { return res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid file content.' }); }
});
app.post('/api/workspace/approve', async (req, res) => {
  const id = (req as express.Request & { workspaceId: string }).workspaceId;
  const proposalId = req.body?.proposalId;
  if (typeof proposalId !== 'string') return res.status(400).json({ error: 'proposalId is required.' });
  const queue = proposals.get(id)!;
  const proposal = queue.get(proposalId);
  if (!proposal) return res.status(404).json({ error: 'Proposal not found or already handled.' });
  getWorkspace(id).set(proposal.path, proposal.content);
  await persistFile(id, proposal.path, proposal.content);
  queue.delete(proposalId);
  return res.json({ approved: true, path: proposal.path, content: proposal.content });
});
app.post('/api/workspace/run', async (req, res) => {
  const id = (req as express.Request & { workspaceId: string }).workspaceId;
  const command = req.body?.command;
  if (typeof command !== 'string' || !command.trim() || command.length > 240) return res.status(400).json({ error: 'Enter a command under 240 characters.' });
  if (!process.env.E2B_API_KEY) return res.status(503).json({ error: 'Isolated terminal is not configured. Add E2B_API_KEY on Render.', code: 'E2B_NOT_CONFIGURED' });
  const normalized = command.trim();
  const allowed = /^(npm install|npm install [a-zA-Z0-9@._/-]+|npm ci|npm run (build|test|lint)|npm test|pip install [a-zA-Z0-9._-]+|node [\\w./-]+|python3? [\\w./-]+|pwd|ls|ls -la|whoami|python3? --version|node --version|npm --version)(\\s+--?[\\w./=@:-]+)*$/;
  if (!allowed.test(normalized) || /[;&|<>$]/.test(normalized)) return res.status(400).json({ error: 'Command not allowed. Supported: npm install, npm run build/test/lint/dev, node file.js, python file.py, ls, pwd and version checks.' });
  try {
    let entry = sandboxes.get(id);
    if (!entry || entry.expiresAt < Date.now()) { const sandbox = await Sandbox.create({ timeoutMs: 10 * 60 * 1000 }); entry = { sandbox, expiresAt: Date.now() + 9 * 60 * 1000 }; sandboxes.set(id, entry); }
    const workspace = getWorkspace(id);
    for (const [path, content] of workspace) await entry.sandbox.files.write('/home/user/' + safePath(path), content);
    const result = await entry.sandbox.commands.run(normalized, { cwd: '/home/user', timeoutMs: 60_000 });
    return res.json({ command: normalized, stdout: result.stdout.slice(0, 12000), stderr: result.stderr.slice(0, 12000), exitCode: result.exitCode, sandbox: 'E2B isolated cloud microVM' });
  } catch (error) { console.error('Sandbox execution error:', error instanceof Error ? error.message : 'unknown'); return res.status(502).json({ error: 'Sandbox command failed or timed out. Check E2B configuration.' }); }
});

app.post('/api/workspace/reject', (req, res) => {
  const id = (req as express.Request & { workspaceId: string }).workspaceId;
  const proposalId = req.body?.proposalId;
  if (typeof proposalId !== 'string' || !proposals.get(id)?.delete(proposalId)) return res.status(404).json({ error: 'Proposal not found.' });
  return res.json({ rejected: true });
});

const agentTools = [
  { type: 'function', name: 'list_workspace_files', description: 'List the relative file paths in the current user workspace.', parameters: { type: 'object', properties: {}, required: [] } },
  { type: 'function', name: 'read_workspace_file', description: 'Read a text file from the current workspace. Use this before proposing edits.', parameters: { type: 'object', properties: { path: { type: 'string', description: 'Relative file path, such as src/main.ts' } }, required: ['path'] } },
  { type: 'function', name: 'propose_file_write', description: 'Propose creating or replacing a text file. This NEVER writes immediately. The user must approve the proposal in the UI before it is applied.', parameters: { type: 'object', properties: { path: { type: 'string', description: 'Relative file path inside the workspace' }, content: { type: 'string', description: 'Complete new text content for the file' }, reason: { type: 'string', description: 'Short explanation of the proposed change' } }, required: ['path', 'content', 'reason'] } },
];

const enabledAgentTools = [...agentTools, { type: 'code_execution' }, { type: 'google_search' }];

function executeAgentTool(name: string, args: Record<string, unknown>, workspaceId: string) {
  const workspace = getWorkspace(workspaceId);
  if (name === 'list_workspace_files') return { files: [...workspace.keys()].sort() };
  if (name === 'read_workspace_file') {
    const path = safePath(args.path);
    const content = workspace.get(path);
    if (content === undefined) return { error: 'File not found', path };
    return { path, content: content.slice(0, MAX_FILE_CHARS) };
  }
  if (name === 'propose_file_write') {
    const path = safePath(args.path);
    if (typeof args.content !== 'string' || args.content.length > MAX_FILE_CHARS) return { error: 'File content must be text under 64,000 characters.' };
    if (typeof args.reason !== 'string' || args.reason.length > 500) return { error: 'A short reason is required.' };
    const queue = proposals.get(workspaceId)!;
    if (queue.size >= 10) return { error: 'There are already 10 pending proposals. Ask the user to review them first.' };
    const proposal: Proposal = { id: randomUUID(), path, content: args.content, createdAt: new Date().toISOString() };
    queue.set(proposal.id, proposal);
    return { proposalId: proposal.id, path, status: 'awaiting_user_approval', reason: args.reason, message: 'The file has NOT been changed. The user must approve this proposal.' };
  }
  return { error: 'Tool not allowed.' };
}

app.post('/api/agent/run', async (req, res) => {
  const workspaceId = (req as express.Request & { workspaceId: string }).workspaceId;
  const prompt = req.body?.prompt;
  const previousInteractionId = req.body?.previousInteractionId;
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 12_000) return res.status(400).json({ error: 'prompt must be between 1 and 12,000 characters.' });
  if (previousInteractionId !== undefined && (typeof previousInteractionId !== 'string' || previousInteractionId.length > 200)) return res.status(400).json({ error: 'Invalid conversation reference.' });
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return res.status(503).json({ error: 'Gemini is not configured. Add GEMINI_API_KEY to the server environment.', code: 'GEMINI_NOT_CONFIGURED' });

  const systemInstruction = [
    'You are Rwanda AI Agent, an expert coding and project assistant for Rwanda and East Africa.',
    'Communicate naturally in Kinyarwanda, English, or French; match the user language.',
    'You can inspect the current virtual workspace using list_workspace_files and read_workspace_file. Use Google Search for current facts and the sandboxed code_execution tool for calculations or isolated code reasoning; code_execution is not the project terminal.',
    'When asked to create or change files, inspect relevant files first, then call propose_file_write. Never claim a file was changed until the user approves the proposal.',
    'Never attempt shell execution, network access, credential access, deletion, or actions outside the declared tools. Never ask for API keys or secrets in chat.',
    'Give a concise summary of tool results and any pending approvals. Do not invent test or deployment results.',
    'For Rwanda-specific facts, do not guess; state when official verification is needed.',
  ].join('\n');

  let interaction: any;
  let latestText = '';
  const allProposals: Array<{ id: string; path: string; createdAt: string }> = [];
  try {
    let body: Record<string, unknown> = { model: GEMINI_MODEL, input: prompt, system_instruction: systemInstruction, tools: enabledAgentTools };
    if (previousInteractionId) body.previous_interaction_id = previousInteractionId;
    for (let round = 0; round < 5; round++) {
      const upstream = await fetch(GEMINI_API_URL, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body), signal: AbortSignal.timeout(90_000),
      });
      interaction = await upstream.json().catch(() => ({}));
      if (!upstream.ok) {
        console.error('Gemini agent API error', upstream.status, interaction?.error?.status || 'unknown');
        return res.status(502).json({ error: 'Gemini Agent request failed. Check the model and API key.', code: 'GEMINI_AGENT_ERROR' });
      }
      const calls = (interaction.steps || []).filter((step: any) => step.type === 'function_call');
      const output = [...(interaction.steps || [])].reverse().find((step: any) => step.type === 'model_output');
      const outputText = output?.content?.filter((part: any) => part.type === 'text').map((part: any) => part.text || '').join('');
      if (outputText) latestText = outputText;
      if (!calls.length) break;
      const results = calls.map((call: any) => {
        let args: Record<string, unknown> = {};
        try { args = typeof call.arguments === 'string' ? JSON.parse(call.arguments) : (call.arguments || {}); } catch { return { type: 'function_result', call_id: call.id, name: call.name, result: { error: 'Invalid tool arguments.' } }; }
        const result = executeAgentTool(call.name, args, workspaceId);
        if (result && typeof result === 'object' && 'proposalId' in result) {
          const proposal = proposals.get(workspaceId)!.get(String(result.proposalId));
          if (proposal) allProposals.push({ id: proposal.id, path: proposal.path, createdAt: proposal.createdAt });
        }
        return { type: 'function_result', call_id: call.id, name: call.name, result: [{ type: 'text', text: JSON.stringify(result) }] };
      });
      body = { model: GEMINI_MODEL, tools: enabledAgentTools, input: results, previous_interaction_id: interaction.id };
    }
    const pending = [...(proposals.get(workspaceId)?.values() || [])].map(({ id, path, createdAt }) => ({ id, path, createdAt }));
    return res.json({ reply: latestText || 'Agent finished processing the request.', interactionId: interaction?.id, model: GEMINI_MODEL, proposals: pending });
  } catch (error) {
    console.error('Agent execution failed:', error instanceof Error ? error.message : 'unknown error');
    return res.status(502).json({ error: 'Rwanda AI Agent could not complete the request.' });
  }
});

app.use(express.static(resolve(process.cwd(), 'dist')));
app.get('*', (_req, res, next) => res.sendFile(resolve(process.cwd(), 'dist', 'index.html'), error => { if (error) next(error); }));
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error instanceof Error && error.message === 'Origin not allowed by CORS') return res.status(403).json({ error: 'Origin not allowed.' });
  console.error('API error:', error instanceof Error ? error.message : error);
  return res.status(500).json({ error: 'Unexpected server error.' });
});
app.listen(port, '0.0.0.0', () => console.log('Rwanda AI Agent API listening on port ' + port + ' with Gemini ' + GEMINI_MODEL));
