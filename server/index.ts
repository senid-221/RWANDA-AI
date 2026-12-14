import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import { resolve, posix } from 'node:path';

type Workspace = Map<string, string>;
type Proposal = { id: string; path: string; content: string; createdAt: string };
const workspaces = new Map<string, Workspace>();
const proposals = new Map<string, Map<string, Proposal>>();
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
      ['README.md', '# My Rwanda AI project\n\nStart building your idea here.\n'],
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
  timestamp: new Date().toISOString(), aiConfigured: Boolean(process.env.GEMINI_API_KEY),
}));

app.use(['/api/workspace', '/api/agent'], (req, res, next) => {
  const id = req.header('x-workspace-id');
  if (!validWorkspaceId(id)) return res.status(400).json({ error: 'A valid workspace ID is required.' });
  (req as express.Request & { workspaceId?: string }).workspaceId = id;
  getWorkspace(id);
  next();
});

app.get('/api/workspace', (req, res) => {
  const id = (req as express.Request & { workspaceId: string }).workspaceId;
  const workspace = getWorkspace(id);
  const pending = [...(proposals.get(id)?.values() || [])].map(({ id: proposalId, path, createdAt }) => ({ id: proposalId, path, createdAt }));
  res.json({ files: [...workspace.keys()].sort(), proposals: pending });
});
app.post('/api/workspace/create', (req, res) => {
  const id = (req as express.Request & { workspaceId: string }).workspaceId;
  try {
    const path = safePath(req.body?.path);
    if (getWorkspace(id).has(path)) return res.status(409).json({ error: 'A file with that path already exists.' });
    if (getWorkspace(id).size >= 200) return res.status(409).json({ error: 'Workspace file limit reached.' });
    getWorkspace(id).set(path, '');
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
app.put('/api/workspace/file', (req, res) => {
  const id = (req as express.Request & { workspaceId: string }).workspaceId;
  try {
    const path = safePath(req.body?.path);
    if (typeof req.body?.content !== 'string' || req.body.content.length > MAX_FILE_CHARS) return res.status(400).json({ error: 'File content must be text under 64,000 characters.' });
    if (!getWorkspace(id).has(path)) return res.status(404).json({ error: 'File not found. Create it first.' });
    getWorkspace(id).set(path, req.body.content);
    return res.json({ saved: true, path });
  } catch (error) { return res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid file content.' }); }
});
app.post('/api/workspace/approve', (req, res) => {
  const id = (req as express.Request & { workspaceId: string }).workspaceId;
  const proposalId = req.body?.proposalId;
  if (typeof proposalId !== 'string') return res.status(400).json({ error: 'proposalId is required.' });
  const queue = proposals.get(id)!;
  const proposal = queue.get(proposalId);
  if (!proposal) return res.status(404).json({ error: 'Proposal not found or already handled.' });
  getWorkspace(id).set(proposal.path, proposal.content);
  queue.delete(proposalId);
  return res.json({ approved: true, path: proposal.path, content: proposal.content });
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
    'You can inspect the current virtual workspace using list_workspace_files and read_workspace_file. Use Google Search for current facts and the sandboxed code_execution tool for calculations or isolated code reasoning; code_execution is not the user's project terminal.',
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
