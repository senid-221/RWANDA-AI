import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { randomUUID, createHash } from 'node:crypto';
import { resolve, posix } from 'node:path';
import { Pool } from 'pg';
import JSZip from 'jszip';
import multer from 'multer';
import pdfParse from 'pdf-parse';
import mammoth from 'mammoth';
import { mkdirSync, existsSync, readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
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
  if (!dbReady) dbReady = (async () => { await db.query("CREATE TABLE IF NOT EXISTS app_users (id UUID PRIMARY KEY, google_sub TEXT UNIQUE NOT NULL, email TEXT NOT NULL, name TEXT NOT NULL, picture TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); CREATE TABLE IF NOT EXISTS app_sessions (token_hash TEXT PRIMARY KEY, user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE, expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); CREATE TABLE IF NOT EXISTS user_workspaces (workspace_id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); CREATE INDEX IF NOT EXISTS user_workspaces_user_idx ON user_workspaces(user_id); CREATE TABLE IF NOT EXISTS workspace_files (workspace_id UUID NOT NULL, path TEXT NOT NULL, content TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (workspace_id, path)); CREATE TABLE IF NOT EXISTS module_carts (id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE, status TEXT NOT NULL DEFAULT 'active', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); CREATE TABLE IF NOT EXISTS module_cart_items (id UUID PRIMARY KEY, cart_id UUID NOT NULL REFERENCES module_carts(id) ON DELETE CASCADE, product_id TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity > 0), unit_price NUMERIC(12,2) NOT NULL CHECK(unit_price > 0), added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(cart_id, product_id)); CREATE TABLE IF NOT EXISTS module_assets (id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE, filename TEXT NOT NULL, stored_path TEXT NOT NULL, mime_type TEXT NOT NULL, size_bytes BIGINT NOT NULL, status TEXT NOT NULL DEFAULT 'uploaded', output_path TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); CREATE INDEX IF NOT EXISTS module_assets_user_idx ON module_assets(user_id, created_at DESC); CREATE TABLE IF NOT EXISTS module_chat_messages (id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE, module TEXT NOT NULL CHECK(module IN ('mindmates','glimmer')), role TEXT NOT NULL CHECK(role IN ('user','assistant')), content TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); CREATE INDEX IF NOT EXISTS module_chat_history_idx ON module_chat_messages(user_id,module,created_at); CREATE TABLE IF NOT EXISTS glimmer_pair_codes (code_hash TEXT PRIMARY KEY, user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE, expires_at TIMESTAMPTZ NOT NULL, consumed_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); CREATE TABLE IF NOT EXISTS glimmer_devices (id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE, name TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL, last_seen_at TIMESTAMPTZ, revoked_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); CREATE INDEX IF NOT EXISTS glimmer_devices_user_idx ON glimmer_devices(user_id, created_at DESC); CREATE TABLE IF NOT EXISTS glimmer_tasks (id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE, device_id UUID NOT NULL REFERENCES glimmer_devices(id) ON DELETE CASCADE, task TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','completed','failed')), result JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), claimed_at TIMESTAMPTZ, completed_at TIMESTAMPTZ); CREATE INDEX IF NOT EXISTS glimmer_tasks_device_idx ON glimmer_tasks(device_id,status,created_at); CREATE TABLE IF NOT EXISTS mindmates_memories (id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE, memory_type TEXT NOT NULL CHECK(memory_type IN ('emotion','event','concern','relationship','coping','goal','insight','summary')), content TEXT NOT NULL, importance REAL NOT NULL DEFAULT 0.5 CHECK(importance >= 0 AND importance <= 1), emotion_valence REAL CHECK(emotion_valence >= -1 AND emotion_valence <= 1), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), last_accessed TIMESTAMPTZ NOT NULL DEFAULT NOW(), access_count INTEGER NOT NULL DEFAULT 0); CREATE INDEX IF NOT EXISTS mindmates_memories_user_idx ON mindmates_memories(user_id,importance DESC,last_accessed DESC); CREATE INDEX IF NOT EXISTS mindmates_memories_search_idx ON mindmates_memories USING GIN (to_tsvector('simple', content)); CREATE TABLE IF NOT EXISTS mindmates_knowledge (id UUID PRIMARY KEY, document_id UUID NOT NULL, user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE, title TEXT NOT NULL, chunk_index INTEGER NOT NULL, content TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); CREATE INDEX IF NOT EXISTS mindmates_knowledge_user_idx ON mindmates_knowledge(user_id,document_id); CREATE INDEX IF NOT EXISTS mindmates_knowledge_search_idx ON mindmates_knowledge USING GIN (to_tsvector('simple', content));"); try { await db.query('CREATE EXTENSION IF NOT EXISTS vector'); await db.query('ALTER TABLE mindmates_knowledge ADD COLUMN IF NOT EXISTS embedding vector(768)'); await db.query('CREATE INDEX IF NOT EXISTS mindmates_knowledge_embedding_idx ON mindmates_knowledge USING hnsw (embedding vector_cosine_ops)'); await db.query('ALTER TABLE mindmates_memories ADD COLUMN IF NOT EXISTS embedding vector(768)'); await db.query('CREATE INDEX IF NOT EXISTS mindmates_memories_embedding_idx ON mindmates_memories USING hnsw (embedding vector_cosine_ops)'); mindmatesVectorReady=true; } catch (error) { console.warn('MindMates vector search unavailable; using full-text retrieval:', error instanceof Error ? error.message : 'unknown'); } })();
  try { await dbReady; } catch (error) { dbReady = null; throw error; }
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

const app = express();
// Render runs the app behind a trusted reverse proxy; use the forwarded client IP for rate limiting.
app.set('trust proxy', 1);
function cookieValue(req: express.Request, name: string): string | null {
  const raw = req.headers.cookie || '';
  const part = raw.split(';').map(v => v.trim()).find(v => v.startsWith(name + '='));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : null;
}
function setCookie(res: express.Response, name: string, value: string, maxAge: number) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', name + '=' + encodeURIComponent(value) + '; HttpOnly; Path=/; SameSite=Lax; Max-Age=' + maxAge + secure);
}
function clearCookie(res: express.Response, name: string) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', name + '=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0' + secure);
}
function hashToken(value: string) { return createHash('sha256').update(value).digest('hex'); }
async function currentUser(req: express.Request) {
  if (!db) return null;
  await ensureDatabase();
  const token = cookieValue(req, 'rwanda_ai_session');
  if (!token) return null;
  const result = await db.query('SELECT u.id, u.email, u.name, u.picture FROM app_sessions s JOIN app_users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at > NOW()', [hashToken(token)]);
  return result.rows[0] || null;
}
app.get('/api/auth/me', async (req, res) => {
  try {
    const user = await currentUser(req);
    if (!user) return res.json({ authenticated: false, googleConfigured: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET), databaseConfigured: Boolean(db), authReady: Boolean(db && process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) });
    return res.json({ authenticated: true, user: { id: user.id, email: user.email, name: user.name, picture: user.picture }, googleConfigured: true, databaseConfigured: true, authReady: true });
  } catch (error) {
    const dbError = error as { code?: string; message?: string };
    console.error('[auth/me] Database initialization or query failed:', dbError.code || 'NO_CODE', dbError.message || 'Unknown database error');
    return res.status(503).json({ error: 'Authentication storage is unavailable.', databaseErrorCode: dbError.code || 'UNKNOWN', hint: 'Check Render logs for the [auth/me] database error. Verify DATABASE_URL and Neon role permissions.' });
  }
});
app.get('/api/auth/google', (_req, res) => {
  if (!db) return res.status(503).send('Google sign-in is not ready: configure DATABASE_URL with your Neon PostgreSQL connection string in Render.');
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId || !process.env.GOOGLE_CLIENT_SECRET) return res.status(503).send('Google sign-in is not configured. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.');
  const redirectUri = process.env.GOOGLE_REDIRECT_URI || (process.env.RENDER_EXTERNAL_URL ? process.env.RENDER_EXTERNAL_URL + '/api/auth/google/callback' : '');
  if (!redirectUri) return res.status(503).send('Set GOOGLE_REDIRECT_URI to your public callback URL.');
  const state = randomUUID();
  setCookie(res, 'rwanda_ai_oauth_state', state, 600);
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account' }).toString();
  return res.redirect(url.toString());
});
app.get('/api/auth/google/callback', async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const expectedState = cookieValue(req, 'rwanda_ai_oauth_state');
  clearCookie(res, 'rwanda_ai_oauth_state');
  if (!code || !state || !expectedState || state !== expectedState) return res.status(400).send('Google sign-in could not be verified. Please try again.');
  if (!db || !process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) return res.status(503).send('Google sign-in requires database and Google OAuth configuration.');
  const redirectUri = process.env.GOOGLE_REDIRECT_URI || (process.env.RENDER_EXTERNAL_URL ? process.env.RENDER_EXTERNAL_URL + '/api/auth/google/callback' : '');
  try {
    await ensureDatabase();
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, redirect_uri: redirectUri, grant_type: 'authorization_code' }), signal: AbortSignal.timeout(15000) });
    const tokens = await tokenResponse.json() as { access_token?: string };
    if (!tokenResponse.ok || !tokens.access_token) return res.status(502).send('Google sign-in token exchange failed.');
    const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: 'Bearer ' + tokens.access_token }, signal: AbortSignal.timeout(15000) });
    const profile = await profileResponse.json() as { sub?: string; email?: string; email_verified?: boolean; name?: string; picture?: string };
    if (!profileResponse.ok || !profile.sub || !profile.email || profile.email_verified !== true) return res.status(403).send('A verified Google email is required.');
    const userId = randomUUID();
    const saved = await db.query('INSERT INTO app_users (id, google_sub, email, name, picture) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (google_sub) DO UPDATE SET email=EXCLUDED.email, name=EXCLUDED.name, picture=EXCLUDED.picture RETURNING id', [userId, profile.sub, profile.email, profile.name || profile.email, profile.picture || null]);
    const sessionToken = randomUUID() + randomUUID();
    await db.query('INSERT INTO app_sessions (token_hash, user_id, expires_at) VALUES ($1,$2,NOW() + INTERVAL \'14 days\')', [hashToken(sessionToken), saved.rows[0].id]);
    setCookie(res, 'rwanda_ai_session', sessionToken, 14 * 24 * 60 * 60);
    return res.redirect('/');
  } catch (error) { console.error('Google OAuth callback failed:', error instanceof Error ? error.message : 'unknown'); return res.status(502).send('Could not complete Google sign-in. Please try again.'); }
});
app.post('/api/auth/logout', async (req, res) => {
  const token = cookieValue(req, 'rwanda_ai_session');
  if (db && token) { try { await ensureDatabase(); await db.query('DELETE FROM app_sessions WHERE token_hash=$1', [hashToken(token)]); } catch { /* session cookie is still cleared */ } }
  clearCookie(res, 'rwanda_ai_session');
  return res.json({ loggedOut: true });
});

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


const port = Number(process.env.PORT || 3001);
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',').map(value => value.trim());
app.disable('x-powered-by');
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
// The browser app and API are served from the same Render origin. Do not run
// the external-origin CORS allowlist over Vite assets: module scripts use CORS
// mode and would otherwise be rejected even though the asset URL returns 200.
// Keep CORS enabled only for explicitly configured external API consumers.
app.use((req, res, next) => {
  const origin = req.get('origin');
  const requestHost = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
  if (origin) {
    try {
      if (new URL(origin).host === requestHost) return next();
    } catch { /* Let the CORS middleware reject malformed origins. */ }
  }
  return cors({
    origin(value, callback) {
      if (!value || allowedOrigins.includes('*') || allowedOrigins.includes(value)) return callback(null, true);
      return callback(new Error('Origin not allowed by CORS'));
    },
  })(req, res, next);
});
app.use(express.json({ limit: '24mb' }));
app.use('/api/', rateLimit({ windowMs: 60_000, limit: 45, standardHeaders: 'draft-7', legacyHeaders: false }));


const moduleUploadDir = resolve(process.env.MODULE_UPLOAD_DIR || '/tmp/rwanda-ai-batchclip');
mkdirSync(moduleUploadDir, { recursive: true });
const moduleUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, moduleUploadDir),
    filename: (_req, file, cb) => cb(null, randomUUID() + (file.originalname.match(/\.[a-z0-9]{1,8}$/i)?.[0] || '.video')),
  }),
  limits: { fileSize: 150 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => cb(null, file.mimetype.startsWith('video/')),
});
const mindmatesDocumentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = file.originalname.toLowerCase().split('.').pop();
    cb(null, ext === 'pdf' || ext === 'docx' || ext === 'txt');
  },
});
async function moduleUser(req: express.Request, res: express.Response) {
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: 'Sign in to use Rwanda AI modules.' }); return null; }
  return user;
}
async function cartPayload(cartId: string, userId: string) {
  const cartResult = await db!.query('SELECT id,status,created_at,updated_at FROM module_carts WHERE id=$1 AND user_id=$2', [cartId,userId]);
  if (!cartResult.rowCount) return null;
  const items = await db!.query('SELECT id,product_id,quantity,unit_price,added_at,(quantity*unit_price)::numeric(12,2) AS total FROM module_cart_items WHERE cart_id=$1 ORDER BY added_at', [cartId]);
  const total = items.rows.reduce((sum: number, item: any) => sum + Number(item.total), 0);
  return { ...cartResult.rows[0], items: items.rows, total: total.toFixed(2) };
}
app.get('/api/modules/status', async (req,res) => {
  try {
    const user=await moduleUser(req,res); if(!user)return;
    return res.json({ modules: {
      mindmates: Boolean(process.env.GEMINI_API_KEY && process.env.DATABASE_URL),
      mindmatesSemanticSearch: mindmatesVectorReady,
      glimmer: Boolean(process.env.GEMINI_API_KEY),
      batchclip: Boolean(process.env.DATABASE_URL),
      cart: Boolean(db),
      tts: Boolean(process.env.ZHIPU_API_KEY),
      epub: true,
    }});
  } catch { return res.status(503).json({error:'Module status unavailable.'}); }
});
app.get('/api/modules/:module/history',async(req,res)=>{
  try{const user=await moduleUser(req,res);if(!user)return;const moduleName=req.params.module;if(!['mindmates','glimmer'].includes(moduleName))return res.status(404).json({error:'Unknown chat module.'});const r=await db!.query('SELECT role,content,created_at FROM module_chat_messages WHERE user_id=$1 AND module=$2 ORDER BY created_at DESC LIMIT 100',[user.id,moduleName]);return res.json({messages:r.rows.reverse()});}
  catch{return res.status(503).json({error:'Chat history is unavailable.'});}
});
async function moduleGeminiReply(message: string, systemInstruction: string) {
  const apiKey=process.env.GEMINI_API_KEY;
  if(!apiKey) throw new Error('Gemini is not configured. Add GEMINI_API_KEY on Render.');
  const upstream=await fetch(GEMINI_API_URL,{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':apiKey},body:JSON.stringify({model:GEMINI_MODEL,input:message,system_instruction:systemInstruction}),signal:AbortSignal.timeout(60000)});
  const data:any=await upstream.json().catch(()=>({}));
  if(!upstream.ok) throw new Error('Gemini request failed. Check GEMINI_API_KEY and GEMINI_MODEL.');
  const output=[...(data.steps||[])].reverse().find((step:any)=>step.type==='model_output');
  return output?.content?.filter((part:any)=>part.type==='text').map((part:any)=>part.text||'').join('\n') || 'Nta gisubizo cyabonetse.';
}
type MindmatesMemoryType = 'emotion'|'event'|'concern'|'relationship'|'coping'|'goal'|'insight'|'summary';
async function saveMindmatesMemory(userId:string,type:MindmatesMemoryType,content:string,importance:number,valence:number|null=null){
  const clean=content.trim().slice(0,500); if(!clean)return;
  const embedding=await embedMindmatesText(clean);
  if(embedding&&mindmatesVectorReady) await db!.query('INSERT INTO mindmates_memories(id,user_id,memory_type,content,importance,emotion_valence,embedding) VALUES($1,$2,$3,$4,$5,$6,$7::vector)',[randomUUID(),userId,type,clean,Math.max(0,Math.min(1,importance)),valence,'['+embedding.join(',')+']']);
  else await db!.query('INSERT INTO mindmates_memories(id,user_id,memory_type,content,importance,emotion_valence) VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),userId,type,clean,Math.max(0,Math.min(1,importance)),valence]);
}
async function extractMindmatesMemories(userId:string,userMessage:string,assistantMessage:string){
  if(userMessage.trim().length<10)return 0;
  const prompt='Extract only durable facts explicitly stated by the user as JSON: {"memories":[{"type":"emotion|event|concern|relationship|coping|goal|insight","content":"brief third-person statement","importance":0.5,"emotion_valence":-0.5}]}. Max 3. Do not infer diagnoses or unstated sensitive facts. Return {"memories":[]} if nothing durable is present.\nUSER: '+userMessage.slice(0,3500)+'\nASSISTANT: '+assistantMessage.slice(0,2500);
  try{
    const raw=await moduleGeminiReply(prompt,'You extract durable conversation memories for MindMates. Output valid JSON only. Never invent facts.');
    const clean=raw.trim().replace(/^\`\`\`(?:json)?/i,'').replace(/\`\`\`$/,'').trim();
    const parsed=JSON.parse(clean); const items=Array.isArray(parsed.memories)?parsed.memories.slice(0,3):[]; let count=0;
    for(const item of items){
      const allowed=['emotion','event','concern','relationship','coping','goal','insight'];
      if(!allowed.includes(item.type)||typeof item.content!=='string'||!item.content.trim())continue;
      const importance=Number(item.importance), valence=item.emotion_valence==null?null:Number(item.emotion_valence);
      await saveMindmatesMemory(userId,item.type,item.content,Number.isFinite(importance)?importance:0.5,valence!==null&&Number.isFinite(valence)?Math.max(-1,Math.min(1,valence)):null); count++;
    }
    return count;
  }catch(error){console.warn('MindMates memory extraction skipped:',error instanceof Error?error.message:'unknown');return 0;}
}
async function retrieveMindmatesMemories(userId:string,query:string){
  if(mindmatesVectorReady){
    const embedding=await embedMindmatesText(query);
    if(embedding){
      const found=await db!.query('SELECT id,memory_type,content,importance,1-(embedding <=> $2::vector) AS score FROM mindmates_memories WHERE user_id=$1 AND importance >= 0.3 AND embedding IS NOT NULL ORDER BY embedding <=> $2::vector LIMIT 5',[userId,'['+embedding.join(',')+']']);
      if(found.rows.length){await db!.query('UPDATE mindmates_memories SET last_accessed=NOW(),access_count=access_count+1 WHERE user_id=$1 AND id=ANY($2::uuid[])',[userId,found.rows.map((row:any)=>row.id)]);return found.rows;}
    }
  }
  const terms=query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word:string)=>word.length>1).slice(0,6);
  if(!terms.length)return [];
  const condition=terms.map((_:string,index:number)=>'content ILIKE $'+(index+2)).join(' OR ');
  return (await db!.query('SELECT id,memory_type,content,importance,0 AS score FROM mindmates_memories WHERE user_id=$1 AND importance >= 0.3 AND ('+condition+') ORDER BY importance DESC,last_accessed DESC LIMIT 5',[userId,...terms.map((word:string)=>'%'+word+'%')])).rows;
}
app.get('/api/modules/mindmates/knowledge',async(req,res)=>{
  try{
    const user=await moduleUser(req,res);if(!user)return;
    const r=await db!.query('SELECT document_id AS id,title,COUNT(*)::int AS chunks,MIN(created_at) AS created_at FROM mindmates_knowledge WHERE user_id=$1 GROUP BY document_id,title ORDER BY MIN(created_at) DESC LIMIT 100',[user.id]);
    return res.json({documents:r.rows});
  }catch{return res.status(503).json({error:'MindMates knowledge base is unavailable.'});}
});
async function storeMindmatesKnowledge(userId:string,title:string,content:string){
  const docId=randomUUID();const chunkSize=1400;const overlap=180;let index=0;
  const client=await db!.connect();
  try{
    await client.query('BEGIN');
    for(let start=0;start<content.length;start+=chunkSize-overlap){
      const chunk=content.slice(start,start+chunkSize).trim();if(!chunk)continue;
      const embedding=await embedMindmatesText(title+'\n'+chunk);
      if(embedding){
        await client.query('INSERT INTO mindmates_knowledge(id,document_id,user_id,title,chunk_index,content,embedding) VALUES($1,$2,$3,$4,$5,$6,$7::vector)',[randomUUID(),docId,userId,title,index++,chunk,'['+embedding.join(',')+']']);
      }else{
        await client.query('INSERT INTO mindmates_knowledge(id,document_id,user_id,title,chunk_index,content) VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),docId,userId,title,index++,chunk]);
      }
    }
    await client.query('COMMIT');
    return {id:docId,title,chunks:index,semantic:mindmatesVectorReady};
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
app.post('/api/modules/mindmates/knowledge',async(req,res)=>{
  try{
    const user=await moduleUser(req,res);if(!user)return;
    const title=typeof req.body?.title==='string'?req.body.title.trim():'';
    const content=typeof req.body?.content==='string'?req.body.content.trim():'';
    if(!title||title.length>180||!content||content.length>100000)return res.status(400).json({error:'Provide a title (max 180 characters) and text (max 100,000 characters).'});
    const saved=await storeMindmatesKnowledge(user.id,title,content);
    return res.status(201).json(saved);
  }catch(e){return res.status(503).json({error:e instanceof Error?e.message:'Could not add knowledge document.'});}
});
app.post('/api/modules/mindmates/knowledge/upload',async(req,res)=>{
  const user=await moduleUser(req,res);if(!user)return;
  mindmatesDocumentUpload.single('file')(req,res,async(error:any)=>{
    if(error)return res.status(400).json({error:error.message||'Could not upload document.'});
    try{
      const file=req.file;
      if(!file)return res.status(400).json({error:'Choose a PDF, DOCX or TXT file (max 12 MB).'});
      const ext=file.originalname.toLowerCase().split('.').pop();
      let extracted='';
      if(ext==='pdf'){
        const parsed=await pdfParse(file.buffer);
        extracted=parsed.text||'';
      }else if(ext==='docx'){
        const parsed=await mammoth.extractRawText({buffer:file.buffer});
        extracted=parsed.value||'';
      }else if(ext==='txt'){
        extracted=file.buffer.toString('utf8');
      }else{
        return res.status(415).json({error:'Only PDF, DOCX and TXT files are supported.'});
      }
      const content=extracted.replace(/\u0000/g,'').trim();
      if(!content)return res.status(422).json({error:'No readable text was found in this document. Scanned PDFs need OCR first.'});
      if(content.length>100000)return res.status(413).json({error:'Extracted text is too long. Maximum is 100,000 characters.'});
      const title=file.originalname.replace(/\.(pdf|docx|txt)$/i,'').slice(0,180)||'Uploaded document';
      const saved=await storeMindmatesKnowledge(user.id,title,content);
      return res.status(201).json({...saved,filename:file.originalname,characters:content.length});
    }catch(e){return res.status(422).json({error:e instanceof Error?e.message:'Could not read this document.'});}
  });
});
app.delete('/api/modules/mindmates/knowledge/:id',async(req,res)=>{
  try{
    const user=await moduleUser(req,res);if(!user)return;
    const r=await db!.query('DELETE FROM mindmates_knowledge WHERE document_id=$1 AND user_id=$2 RETURNING document_id',[req.params.id,user.id]);
    if(!r.rowCount)return res.status(404).json({error:'Knowledge document not found.'});
    return res.json({deleted:true});
  }catch{return res.status(503).json({error:'Could not delete knowledge document.'});}
});
let mindmatesVectorReady=false;
async function embedMindmatesText(value:string):Promise<number[]|null>{
  const apiKey=process.env.GEMINI_API_KEY;
  if(!apiKey||!mindmatesVectorReady)return null;
  try{
    const response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent',{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':apiKey},body:JSON.stringify({model:'models/gemini-embedding-001',content:{parts:[{text:value.slice(0,8000)}]},outputDimensionality:768}),signal:AbortSignal.timeout(15000)});
    if(!response.ok)return null;
    const data:any=await response.json();
    const values=data.embedding?.values;
    return Array.isArray(values)&&values.length===768&&values.every((n:any)=>Number.isFinite(n))?values:null;
  }catch{return null;}
}
async function retrieveMindmatesKnowledge(userId:string,question:string){
  const embedding=await embedMindmatesText(question);
  if(embedding){
    try{
      const vector='['+embedding.join(',')+']';
      const semantic=await db!.query('SELECT title,content,1-(embedding <=> $2::vector) AS score FROM mindmates_knowledge WHERE user_id=$1 AND embedding IS NOT NULL ORDER BY embedding <=> $2::vector LIMIT 5',[userId,vector]);
      if(semantic.rows.length)return semantic.rows;
    }catch(error){console.warn('MindMates semantic retrieval failed; falling back to text search:',error instanceof Error?error.message:'unknown');}
  }
  const terms=question.trim().split(/\s+/).filter(Boolean).slice(0,12).join(' ');
  if(!terms)return [];
  const r=await db!.query("SELECT title,content,ts_rank(to_tsvector('simple',content),plainto_tsquery('simple',$2)) AS score FROM mindmates_knowledge WHERE user_id=$1 AND to_tsvector('simple',content) @@ plainto_tsquery('simple',$2) ORDER BY score DESC LIMIT 5",[userId,terms]);
  if(r.rows.length)return r.rows;
  const keyword=question.trim().slice(0,70);
  if(keyword.length<3)return [];
  const fallback=await db!.query('SELECT title,content,0 AS score FROM mindmates_knowledge WHERE user_id=$1 AND content ILIKE $2 ORDER BY created_at DESC LIMIT 3',[userId,'%'+keyword+'%']);
  return fallback.rows;
}
function detectMindmatesCrisis(message:string): {crisis:boolean; intent:string|null} {
  const text=message.toLocaleLowerCase();
  const patterns=[
    /\b(suicide|suicidal|kill myself|end my life|want to die|wish i was dead|self[- ]?harm|hurt myself|cut myself)\b/i,
    /\b(kwiyahura|kwiyica|kwangiza umubiri wanjye|kwikomeretsa|ndashaka gupfa|sinshaka kubaho|ndambiwe kubaho)\b/i,
    /(me suicider|mettre fin à mes jours|me faire du mal|je veux mourir|envie de mourir)/i,
    /(自杀|不想活|结束生命|活不下去|想死|自残|伤害自己|杀人)/
  ];
  if(patterns.some(pattern=>pattern.test(text))) return {crisis:true,intent:'self_harm_or_immediate_danger'};
  if(/\b(hurt|kill|attack) (someone|him|her|them)\b|\bkwica umuntu\b|\bblesser quelqu'un\b/i.test(text)) return {crisis:true,intent:'harm_to_others'};
  return {crisis:false,intent:null};
}
const MINDMATES_SYSTEM_PROMPT = [
  'You are MindMates, a warm, empathetic emotional-support companion.',
  'Match the language used by the user, especially Kinyarwanda, English, or French.',
  'Validate feelings before offering guidance. Listen actively, summarize briefly, and use gentle CBT-inspired questions rather than lecturing.',
  'Keep mobile-friendly answers concise and broken into short paragraphs.',
  'Never diagnose, prescribe medication, claim to be a licensed clinician, or replace professional care.',
  'Do not assume or invent personal facts. Use the supplied conversation history only to maintain context.',
  'Use retrieved knowledge only when relevant and never fabricate citations or facts.',
  'If a user may be in crisis, prioritize immediate safety over ordinary counseling. Encourage them to move near a trusted person, contact local emergency services, or go to the nearest hospital. Ask if they are in immediate danger. Do not invent hotline numbers.'
].join('\n');
app.post('/api/modules/mindmates/chat',async(req,res)=>{
  try {
    const user=await moduleUser(req,res);if(!user)return;
    const message=req.body?.message;
    if(typeof message!=='string'||!message.trim()||message.length>8000)return res.status(400).json({error:'Message must be between 1 and 8,000 characters.'});
    const crisis=detectMindmatesCrisis(message);
    const durableMemories=crisis.crisis?[]:await retrieveMindmatesMemories(user.id,message);
    const memoryContext=durableMemories.length?'\n\nRelevant remembered context (may be incomplete; do not assume it is current):\n'+durableMemories.map((item:any)=>'['+item.memory_type+'] '+item.content).join('\n'):'';
    const recent=await db!.query("SELECT role,content FROM module_chat_messages WHERE user_id=$1 AND module='mindmates' ORDER BY created_at DESC LIMIT 12",[user.id]);
    const history=recent.rows.reverse().map((item:any)=>({role:item.role,content:item.content}));
    let reply:string;
    if(crisis.crisis){
      const isKinyarwanda=/kwiyahura|kwiyica|ndashaka gupfa|sinshaka kubaho|kwikomeretsa/i.test(message);
      const isFrench=/suicider|mourir|me faire du mal|mettre fin à mes jours/i.test(message);
      reply=isKinyarwanda
        ? 'Mbabajwe n’uko uri kunyura muri ibi bihe bikomeye. Umutekano wawe ni ingenzi. **Niba ushobora kwigirira nabi cyangwa ukaba uri mu kaga ako kanya, jya ahari umuntu wizeye, mubwire uko umeze, hamagara ubutabazi bwihutirwa cyangwa ujye ku bitaro bikwegereye ubu.** Ntugume wenyine. Ese muri aka kanya uri mu kaga cyangwa ufite umugambi wo kwigirira nabi?'
        : isFrench
        ? 'Je suis désolé que vous traversiez une telle douleur. Votre sécurité est la priorité. **Si vous risquez de vous faire du mal maintenant, rapprochez-vous immédiatement d’une personne de confiance, contactez les services d’urgence locaux ou rendez-vous aux urgences d’un hôpital. Ne restez pas seul(e).** Êtes-vous en danger immédiat en ce moment ?'
        : 'I’m really sorry you’re facing this. Your safety comes first. **If you might hurt yourself or someone else now, move near a trusted person, tell them what is happening, contact local emergency services, or go to the nearest hospital immediately. Please do not stay alone.** Are you in immediate danger right now?';
    } else {
      const knowledge=await retrieveMindmatesKnowledge(user.id,message);
      const context=knowledge.length?'\n\nRelevant user-provided knowledge (use only if relevant):\n'+knowledge.map((item:any)=>'['+item.title+']\n'+item.content).join('\n\n'):'';
      const conversation=history.length?'\n\nRecent conversation history (oldest first):\n'+history.map((item:any)=>item.role.toUpperCase()+': '+item.content).join('\n'):'';
      reply=await moduleGeminiReply('Conversation context:'+conversation+memoryContext+'\n\nCurrent user message: '+message+context,MINDMATES_SYSTEM_PROMPT);
    }
    await db!.query('INSERT INTO module_chat_messages(id,user_id,module,role,content) VALUES($1,$2,$3,$4,$5),($6,$2,$3,$7,$8)',[randomUUID(),user.id,'mindmates','user',message,randomUUID(),'assistant',reply]);
    const memoriesCreated=crisis.crisis?0:await extractMindmatesMemories(user.id,message,reply);
    return res.json({reply,provider:crisis.crisis?'MindMates safety protocol':'Gemini',isCrisis:crisis.crisis,intent:crisis.intent,memoriesCreated});
  }catch(e){return res.status(502).json({error:e instanceof Error?e.message:'MindMates request failed.'});}
});
app.get('/api/modules/mindmates/memory',async(req,res)=>{
  try{const user=await moduleUser(req,res);if(!user)return;
    const stats=await db!.query("SELECT COUNT(*)::int AS total,COUNT(*) FILTER(WHERE memory_type='emotion')::int AS emotions,COUNT(*) FILTER(WHERE memory_type='event')::int AS events,COUNT(*) FILTER(WHERE memory_type='concern')::int AS concerns,COUNT(*) FILTER(WHERE memory_type='summary')::int AS summaries FROM mindmates_memories WHERE user_id=$1",[user.id]);
    const memories=await db!.query('SELECT id,memory_type,content,importance,created_at FROM mindmates_memories WHERE user_id=$1 ORDER BY importance DESC,last_accessed DESC LIMIT 20',[user.id]);
    return res.json({stats:stats.rows[0],memories:memories.rows});
  }catch{return res.status(503).json({error:'MindMates memory is unavailable.'});}
});
app.delete('/api/modules/mindmates/memory',async(req,res)=>{
  try{const user=await moduleUser(req,res);if(!user)return;const result=await db!.query('DELETE FROM mindmates_memories WHERE user_id=$1',[user.id]);return res.json({deletedCount:result.rowCount||0});}
  catch{return res.status(503).json({error:'Could not clear MindMates memories.'});}
});
app.post('/api/modules/mindmates/memory/session',async(req,res)=>{
  try{const user=await moduleUser(req,res);if(!user)return;const messages=req.body?.messages;
    if(!Array.isArray(messages)||messages.length<4||messages.length>40)return res.status(400).json({error:'A session must contain between 4 and 40 messages.'});
    const transcript=messages.slice(-10).map((item:any)=>({role:item?.role==='user'?'user':'assistant',content:typeof item?.content==='string'?item.content.slice(0,2500):''})).filter((item:any)=>item.content);
    if(transcript.length<4)return res.status(400).json({error:'Not enough valid conversation messages.'});
    const summary=await moduleGeminiReply('Summarize the user’s main concern, emotions and discussed next steps in 2–3 concise sentences. Only include facts stated by the user.\n'+transcript.map((item:any)=>item.role.toUpperCase()+': '+item.content).join('\n'),'You create careful third-person MindMates session summaries. Output only the summary.');
    await saveMindmatesMemory(user.id,'summary',summary,0.6);return res.json({saved:true});
  }catch{return res.status(502).json({error:'Could not save MindMates session summary.'});}
});

async function glimmerDevice(req: express.Request) {
  const header = req.header('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || !db) return null;
  await ensureDatabase();
  const found = await db.query('SELECT id,user_id,name FROM glimmer_devices WHERE token_hash=$1 AND revoked_at IS NULL', [hashToken(token)]);
  if (!found.rowCount) return null;
  await db.query('UPDATE glimmer_devices SET last_seen_at=NOW() WHERE id=$1', [found.rows[0].id]);
  return found.rows[0] as { id:string; user_id:string; name:string };
}

app.post('/api/modules/glimmer/pair-code', async (req,res) => {
  try {
    const user=await moduleUser(req,res); if(!user)return;
    const code=randomUUID().replace(/-/g,'').slice(0,8).toUpperCase();
    await db!.query('UPDATE glimmer_pair_codes SET consumed_at=NOW() WHERE user_id=$1 AND consumed_at IS NULL',[user.id]);
    await db!.query('INSERT INTO glimmer_pair_codes(code_hash,user_id,expires_at) VALUES($1,$2,NOW()+INTERVAL \'10 minutes\')',[hashToken(code),user.id]);
    return res.status(201).json({code,expiresInSeconds:600});
  } catch { return res.status(503).json({error:'Could not create a Glimmer pairing code.'}); }
});
app.get('/api/modules/glimmer/devices', async (req,res) => {
  try {
    const user=await moduleUser(req,res); if(!user)return;
    const rows=await db!.query('SELECT id,name,last_seen_at,created_at FROM glimmer_devices WHERE user_id=$1 AND revoked_at IS NULL ORDER BY created_at DESC',[user.id]);
    return res.json({devices:rows.rows});
  } catch { return res.status(503).json({error:'Could not load paired Glimmer devices.'}); }
});
app.delete('/api/modules/glimmer/devices/:id', async (req,res) => {
  try {
    const user=await moduleUser(req,res); if(!user)return;
    const result=await db!.query('UPDATE glimmer_devices SET revoked_at=NOW() WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL RETURNING id',[req.params.id,user.id]);
    if(!result.rowCount)return res.status(404).json({error:'Paired device not found.'});
    await db!.query("UPDATE glimmer_tasks SET status='failed',result=jsonb_build_object('error','Device disconnected') WHERE device_id=$1 AND status IN ('queued','running')",[req.params.id]);
    return res.json({revoked:true});
  } catch { return res.status(503).json({error:'Could not disconnect the device.'}); }
});
app.post('/api/glimmer/device/pair', async (req,res) => {
  try {
    const code=typeof req.body?.code==='string'?req.body.code.trim().toUpperCase():'';
    const name=typeof req.body?.name==='string'?req.body.name.trim().slice(0,80):'Windows PC';
    if(!/^[A-F0-9]{8}$/.test(code))return res.status(400).json({error:'Enter the 8-character pairing code shown in Rwanda AI.'});
    await ensureDatabase();
    const client=await db!.connect();
    try {
      await client.query('BEGIN');
      const pair=await client.query('SELECT user_id FROM glimmer_pair_codes WHERE code_hash=$1 AND consumed_at IS NULL AND expires_at>NOW() FOR UPDATE',[hashToken(code)]);
      if(!pair.rowCount){await client.query('ROLLBACK');return res.status(400).json({error:'Pairing code is invalid, expired, or already used.'});}
      const userId=pair.rows[0].user_id;
      await client.query('UPDATE glimmer_pair_codes SET consumed_at=NOW() WHERE code_hash=$1',[hashToken(code)]);
      const id=randomUUID(), token=randomUUID()+randomUUID();
      await client.query('INSERT INTO glimmer_devices(id,user_id,name,token_hash) VALUES($1,$2,$3,$4)',[id,userId,name||'Windows PC',hashToken(token)]);
      await client.query('COMMIT');
      return res.status(201).json({deviceId:id,deviceToken:token,name:name||'Windows PC',message:'Device paired. Save this token securely on this PC.'});
    } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  } catch { return res.status(503).json({error:'Could not pair this Windows PC.'}); }
});
app.get('/api/glimmer/device/next-task', async (req,res) => {
  const device=await glimmerDevice(req);
  if(!device)return res.status(401).json({error:'Device token is invalid or revoked.'});
  const client=await db!.connect();
  try {
    await client.query('BEGIN');
    const task=await client.query("SELECT id,task FROM glimmer_tasks WHERE device_id=$1 AND status='queued' ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1",[device.id]);
    if(!task.rowCount){await client.query('COMMIT');return res.json({task:null});}
    await client.query("UPDATE glimmer_tasks SET status='running',claimed_at=NOW() WHERE id=$1",[task.rows[0].id]);
    await client.query('COMMIT');
    return res.json({task:task.rows[0]});
  } catch { await client.query('ROLLBACK'); return res.status(503).json({error:'Could not fetch the next task.'}); }
  finally { client.release(); }
});
app.post('/api/glimmer/device/tasks/:id/result', async (req,res) => {
  const device=await glimmerDevice(req);
  if(!device)return res.status(401).json({error:'Device token is invalid or revoked.'});
  const status=req.body?.status;
  const result=req.body?.result;
  if(!['completed','failed'].includes(status)||!result||typeof result!=='object')return res.status(400).json({error:'A completed/failed status and result object are required.'});
  const updated=await db!.query("UPDATE glimmer_tasks SET status=$1,result=$2::jsonb,completed_at=NOW() WHERE id=$3 AND device_id=$4 AND status='running' RETURNING id",[status,JSON.stringify(result),req.params.id,device.id]);
  if(!updated.rowCount)return res.status(404).json({error:'Running task not found for this device.'});
  return res.json({saved:true});
});
app.post('/api/modules/glimmer/tasks', async (req,res) => {
  try {
    const user=await moduleUser(req,res); if(!user)return;
    const deviceId=req.body?.deviceId, task=typeof req.body?.task==='string'?req.body.task.trim():'';
    if(typeof deviceId!=='string'||!task||task.length>4000)return res.status(400).json({error:'Choose a paired device and enter a task under 4,000 characters.'});
    const device=await db!.query('SELECT id FROM glimmer_devices WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL',[deviceId,user.id]);
    if(!device.rowCount)return res.status(404).json({error:'Paired device not found.'});
    const id=randomUUID();
    await db!.query('INSERT INTO glimmer_tasks(id,user_id,device_id,task) VALUES($1,$2,$3,$4)',[id,user.id,deviceId,task]);
    return res.status(201).json({id,status:'queued'});
  } catch { return res.status(503).json({error:'Could not queue the Glimmer task.'}); }
});
app.get('/api/modules/glimmer/tasks', async (req,res) => {
  try {
    const user=await moduleUser(req,res); if(!user)return;
    const rows=await db!.query('SELECT t.id,t.task,t.status,t.result,t.created_at,t.completed_at,d.name AS device_name FROM glimmer_tasks t JOIN glimmer_devices d ON d.id=t.device_id WHERE t.user_id=$1 ORDER BY t.created_at DESC LIMIT 30',[user.id]);
    return res.json({tasks:rows.rows});
  } catch { return res.status(503).json({error:'Could not load Glimmer task history.'}); }
});

app.post('/api/modules/glimmer/chat',async(req,res)=>{
  try {
    const user=await moduleUser(req,res);if(!user)return;
    const message=req.body?.message;
    if(typeof message!=='string'||!message.trim()||message.length>8000)return res.status(400).json({error:'Task description is required (max 8,000 characters).'});
    const reply=await moduleGeminiReply(message,[
      'You are Glimmer, an AI task-planning agent. Respond in the user language.',
      'Break goals into clear steps, identify required tools and risks, and request explicit user confirmation before consequential actions.',
      'This hosted module is planning-only: it cannot see the user desktop, capture screenshots, click controls, or run local GUI automation. Never claim to have performed such actions.',
      'Offer a safe execution checklist and state what integrations would be needed.'
    ].join('\n'));
    await db!.query('INSERT INTO module_chat_messages(id,user_id,module,role,content) VALUES($1,$2,$3,$4,$5),($6,$2,$3,$7,$8)',[randomUUID(),user.id,'glimmer','user',message,randomUUID(),'assistant',reply]);
    return res.json({reply,mode:'planning-only',provider:'Gemini'});
  }catch(e){return res.status(502).json({error:e instanceof Error?e.message:'Glimmer request failed.'});}
});
app.get('/api/modules/cart',async(req,res)=>{
  try{const user=await moduleUser(req,res);if(!user)return;const r=await db!.query("SELECT id,status,created_at,updated_at FROM module_carts WHERE user_id=$1 AND status='active' ORDER BY updated_at DESC LIMIT 20",[user.id]);return res.json({carts:r.rows});}
  catch{return res.status(503).json({error:'Could not list carts.'});}
});
app.post('/api/modules/cart',async(req,res)=>{
  try{const user=await moduleUser(req,res);if(!user)return;await ensureDatabase();const id=randomUUID();await db!.query("INSERT INTO module_carts(id,user_id) VALUES($1,$2)",[id,user.id]);return res.status(201).json(await cartPayload(id,user.id));}
  catch(e){return res.status(503).json({error:e instanceof Error?e.message:'Could not create cart.'});}
});
app.get('/api/modules/cart/:id',async(req,res)=>{
  try{const user=await moduleUser(req,res);if(!user)return;const cart=await cartPayload(req.params.id,user.id);if(!cart)return res.status(404).json({error:'Cart not found.'});return res.json(cart);}
  catch{return res.status(503).json({error:'Cart storage unavailable.'});}
});
app.post('/api/modules/cart/:id/items',async(req,res)=>{
  try{
    const user=await moduleUser(req,res);if(!user)return;const cart=await cartPayload(req.params.id,user.id);if(!cart)return res.status(404).json({error:'Cart not found.'});
    const {productId,quantity=1,unitPrice}=req.body||{};
    if(typeof productId!=='string'||!productId.trim()||productId.length>100||!Number.isInteger(quantity)||quantity<1||quantity>999||!Number.isFinite(Number(unitPrice))||Number(unitPrice)<=0)return res.status(400).json({error:'Provide productId, positive unitPrice and quantity (1–999).'});
    await db!.query('INSERT INTO module_cart_items(id,cart_id,product_id,quantity,unit_price) VALUES($1,$2,$3,$4,$5) ON CONFLICT(cart_id,product_id) DO UPDATE SET quantity=module_cart_items.quantity+EXCLUDED.quantity,unit_price=EXCLUDED.unit_price',[randomUUID(),req.params.id,productId.trim(),quantity,Number(unitPrice)]);
    await db!.query('UPDATE module_carts SET updated_at=NOW() WHERE id=$1',[req.params.id]);
    return res.json(await cartPayload(req.params.id,user.id));
  }catch(e){return res.status(503).json({error:e instanceof Error?e.message:'Could not update cart.'});}
});
app.patch('/api/modules/cart/:cartId/items/:itemId',async(req,res)=>{
  try{const user=await moduleUser(req,res);if(!user)return;const cart=await cartPayload(req.params.cartId,user.id);if(!cart)return res.status(404).json({error:'Cart not found.'});const quantity=req.body?.quantity;if(!Number.isInteger(quantity)||quantity<1||quantity>999)return res.status(400).json({error:'Quantity must be an integer from 1 to 999.'});const updated=await db!.query('UPDATE module_cart_items SET quantity=$1 WHERE id=$2 AND cart_id=$3 RETURNING id',[quantity,req.params.itemId,req.params.cartId]);if(!updated.rowCount)return res.status(404).json({error:'Cart item not found.'});await db!.query('UPDATE module_carts SET updated_at=NOW() WHERE id=$1',[req.params.cartId]);return res.json(await cartPayload(req.params.cartId,user.id));}
  catch{return res.status(503).json({error:'Could not update item quantity.'});}
});
app.post('/api/modules/cart/:id/clear',async(req,res)=>{
  try{const user=await moduleUser(req,res);if(!user)return;const cart=await cartPayload(req.params.id,user.id);if(!cart)return res.status(404).json({error:'Cart not found.'});await db!.query('DELETE FROM module_cart_items WHERE cart_id=$1',[req.params.id]);await db!.query("UPDATE module_carts SET status='abandoned',updated_at=NOW() WHERE id=$1",[req.params.id]);return res.json(await cartPayload(req.params.id,user.id));}
  catch{return res.status(503).json({error:'Could not clear cart.'});}
});
app.post('/api/modules/cart/:id/merge',async(req,res)=>{
  try{const user=await moduleUser(req,res);if(!user)return;const target=await cartPayload(req.params.id,user.id);if(!target)return res.status(404).json({error:'Target cart not found.'});const sourceId=req.body?.sourceCartId;if(typeof sourceId!=='string')return res.status(400).json({error:'sourceCartId is required.'});const source=await cartPayload(sourceId,user.id);if(!source)return res.status(404).json({error:'Source cart not found.'});for(const item of source.items){await db!.query('INSERT INTO module_cart_items(id,cart_id,product_id,quantity,unit_price) VALUES($1,$2,$3,$4,$5) ON CONFLICT(cart_id,product_id) DO UPDATE SET quantity=module_cart_items.quantity+EXCLUDED.quantity,unit_price=EXCLUDED.unit_price',[randomUUID(),req.params.id,item.product_id,item.quantity,Number(item.unit_price)]);}await db!.query("UPDATE module_carts SET status='merged',updated_at=NOW() WHERE id=$1",[sourceId]);return res.json(await cartPayload(req.params.id,user.id));}
  catch{return res.status(503).json({error:'Could not merge carts.'});}
});
app.delete('/api/modules/cart/:cartId/items/:itemId',async(req,res)=>{
  try{const user=await moduleUser(req,res);if(!user)return;const cart=await cartPayload(req.params.cartId,user.id);if(!cart)return res.status(404).json({error:'Cart not found.'});await db!.query('DELETE FROM module_cart_items WHERE id=$1 AND cart_id=$2',[req.params.itemId,req.params.cartId]);await db!.query('UPDATE module_carts SET updated_at=NOW() WHERE id=$1',[req.params.cartId]);return res.json(await cartPayload(req.params.cartId,user.id));}
  catch{return res.status(503).json({error:'Could not remove cart item.'});}
});
app.post('/api/modules/epub/convert',async(req,res)=>{
  try{
    const user=await moduleUser(req,res);if(!user)return;
    const {filename,data}=req.body||{};
    if(typeof filename!=='string'||!filename.toLowerCase().endsWith('.epub')||typeof data!=='string'||data.length>20*1024*1024)return res.status(400).json({error:'Upload a valid EPUB file smaller than 15 MB.'});
    const buffer=Buffer.from(data,'base64');if(buffer.length>15*1024*1024)return res.status(413).json({error:'EPUB file exceeds 15 MB.'});
    const zip=await JSZip.loadAsync(buffer);
    const container=await zip.file('META-INF/container.xml')?.async('text');
    const opfPath=container?.match(/full-path=["']([^"']+)["']/i)?.[1];
    if(!opfPath)return res.status(400).json({error:'EPUB package metadata was not found.'});
    const opf=await zip.file(opfPath)?.async('text');if(!opf)return res.status(400).json({error:'EPUB package document is missing.'});
    const base=opfPath.includes('/')?opfPath.slice(0,opfPath.lastIndexOf('/')+1):'';
    const manifest=new Map<string,string>();
    for(const m of opf.matchAll(/<item\b([^>]*)\/?\s*>/gi)){const id=m[1].match(/\bid=["']([^"']+)["']/i)?.[1];const href=m[1].match(/\bhref=["']([^"']+)["']/i)?.[1];if(id&&href)manifest.set(id,base+decodeURIComponent(href));}
    const spine=[...opf.matchAll(/<itemref\b[^>]*\bidref=["']([^"']+)["'][^>]*\/?\s*>/gi)].map(m=>m[1]);
    const chunks:string[]=[];
    for(const id of spine){const path=manifest.get(id);if(!path)continue;const html=await zip.file(path)?.async('text');if(!html)continue;const clean=html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<\/(p|div|h[1-6]|li|br|section|article)>/gi,'\n').replace(/<[^>]+>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/[ \t]+/g,' ').replace(/\n\s*\n+/g,'\n\n').trim();if(clean)chunks.push(clean);}
    const fullText=chunks.join('\n\n');if(!fullText)return res.status(422).json({error:'No readable text was found in this EPUB.'});
    const chapterPattern=/(?:^|\n)\s*((?:chapter|part)\s+\d+[^\n]*|第[0-9一二三四五六七八九十百千]+[章节卷][^\n]*|序章[^\n]*|Prologue[^\n]*)/gim;
    const matches=[...fullText.matchAll(chapterPattern)];const chapters=matches.map((m,i)=>({title:m[1].trim(),start:m.index||0,end:i+1<matches.length?(matches[i+1].index||fullText.length):fullText.length})).map(c=>({title:c.title,text:fullText.slice(c.start,c.end).trim()}));
    return res.json({filename,characters:fullText.length,chapterCount:chapters.length,text:fullText.slice(0,1_500_000),chapters:chapters.slice(0,500)});
  }catch(e){return res.status(400).json({error:e instanceof Error?e.message:'Could not parse EPUB.'});}
});
app.post('/api/modules/tts',async(req,res)=>{
  try{
    const user=await moduleUser(req,res);if(!user)return;
    const {text,voice='female'}=req.body||{};
    if(typeof text!=='string'||!text.trim()||text.length>5000)return res.status(400).json({error:'Text must be between 1 and 5,000 characters per generation.'});
    if(!process.env.ZHIPU_API_KEY)return res.status(503).json({error:'NovelTTS needs ZHIPU_API_KEY. Add it to the server environment.'});
    const base=(process.env.ZHIPU_API_BASE||'https://open.bigmodel.cn/api/paas/v4/').replace(/\/?$/,'/');
    const upstream=await fetch(base+'audio/speech',{method:'POST',headers:{Authorization:'Bearer '+process.env.ZHIPU_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model:'glm-tts',input:text,voice:voice==='male'?'male':'female',speed:1,volume:1,response_format:'wav'}),signal:AbortSignal.timeout(90000)});
    if(!upstream.ok){console.error('Zhipu TTS returned',upstream.status);return res.status(502).json({error:'GLM-TTS provider failed. Check ZHIPU_API_KEY and provider quota.'});}
    const audio=Buffer.from(await upstream.arrayBuffer());res.setHeader('Content-Type','audio/wav');res.setHeader('Content-Disposition','attachment; filename="rwanda-ai-audio.wav"');return res.send(audio);
  }catch(e){return res.status(502).json({error:e instanceof Error?e.message:'TTS generation failed.'});}
});
app.post('/api/modules/batchclip/upload',async(req,res,next)=>{try{const user=await moduleUser(req,res);if(!user)return;next()}catch{return res.status(503).json({error:'Could not verify account before upload.'})}},moduleUpload.single('file'),async(req,res)=>{
  try{
    const user=await moduleUser(req,res);if(!user)return;
    const file=req.file;if(!file)return res.status(400).json({error:'Choose a supported video file (maximum 150 MB).'});
    const id=randomUUID();await db!.query('INSERT INTO module_assets(id,user_id,filename,stored_path,mime_type,size_bytes) VALUES($1,$2,$3,$4,$5,$6)',[id,user.id,file.originalname.slice(0,240),file.path,file.mimetype,file.size]);
    return res.status(201).json({asset:{id,filename:file.originalname,size:file.size,status:'uploaded'}});
  }catch(e){return res.status(503).json({error:e instanceof Error?e.message:'Video upload failed.'});}
});
app.get('/api/modules/batchclip/assets',async(req,res)=>{
  try{const user=await moduleUser(req,res);if(!user)return;const r=await db!.query('SELECT id,filename,mime_type,size_bytes AS size,status,created_at FROM module_assets WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100',[user.id]);return res.json({assets:r.rows});}
  catch{return res.status(503).json({error:'Could not load video assets.'});}
});
app.post('/api/modules/batchclip/:id/process',async(req,res)=>{
  try{
    const user=await moduleUser(req,res);if(!user)return;
    const r=await db!.query('SELECT id,stored_path,filename FROM module_assets WHERE id=$1 AND user_id=$2',[req.params.id,user.id]);if(!r.rowCount)return res.status(404).json({error:'Video asset not found.'});
    const output=resolve(moduleUploadDir,randomUUID()+'_processed.mp4');
    const child=spawn('ffmpeg',['-y','-i',r.rows[0].stored_path,'-c:v','libx264','-preset','veryfast','-crf','23','-c:a','aac',output],{stdio:'ignore'});
    const code=await new Promise<number| null>((resolvePromise,reject)=>{child.on('error',reject);child.on('close',resolvePromise);});
    if(code!==0)return res.status(503).json({error:'FFmpeg is not installed or video processing failed. Install FFmpeg in the deployment image.'});
    await db!.query("UPDATE module_assets SET status='processed',output_path=$1 WHERE id=$2",[output,req.params.id]);
    return res.json({processed:true,filename:r.rows[0].filename,output:'Processed video saved in temporary module storage.'});
  }catch(e){return res.status(503).json({error:e instanceof Error?e.message:'Video processing failed.'});}
});

app.get('/api/health', (_req, res) => res.json({
  status: 'ok', service: 'rwanda-ai-api', provider: 'Google Gemini', model: GEMINI_MODEL,
  agentTools: ['list_workspace_files', 'read_workspace_file', 'propose_file_write', 'code_execution', 'google_search'],
  timestamp: new Date().toISOString(), aiConfigured: Boolean(process.env.GEMINI_API_KEY), sandboxConfigured: Boolean(process.env.E2B_API_KEY), databaseConfigured: Boolean(process.env.DATABASE_URL),
}));

app.use(['/api/workspace', '/api/agent'], async (req, res, next) => {
  try {
    if (!db) return res.status(503).json({ error: 'Sign-in and private workspaces require DATABASE_URL.' });
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in with Google to access your workspace.', code: 'AUTH_REQUIRED' });
    const id = req.header('x-workspace-id');
    if (!validWorkspaceId(id)) return res.status(400).json({ error: 'A valid workspace ID is required.' });
    await db.query('INSERT INTO user_workspaces (workspace_id, user_id) VALUES ($1,$2) ON CONFLICT (workspace_id) DO NOTHING', [id, user.id]);
    const ownership = await db.query('SELECT 1 FROM user_workspaces WHERE workspace_id=$1 AND user_id=$2', [id, user.id]);
    if (!ownership.rowCount) return res.status(403).json({ error: 'This workspace belongs to another account.' });
    (req as express.Request & { workspaceId?: string; userId?: string }).workspaceId = id;
    (req as express.Request & { userId?: string }).userId = user.id;
    await hydrateWorkspace(id); getWorkspace(id); next();
  } catch (error) { console.error('Workspace access error', error); res.status(503).json({ error: 'Workspace storage is unavailable. Check DATABASE_URL.' }); }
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

const distDir = resolve(process.cwd(), 'dist');
const distAssetsDir = resolve(distDir, 'assets');

// Serve Vite's hashed production bundles explicitly before the SPA fallback.
// Missing JS/CSS must return a real 404, never index.html with the wrong MIME type.
app.use('/assets', express.static(distAssetsDir, {
  fallthrough: true,
  immutable: true,
  maxAge: '1y',
  index: false,
}));
app.use('/assets', (_req, res) => res.status(404).type('text/plain').send('Frontend asset not found.'));
app.use(express.static(distDir, { index: false, fallthrough: true }));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'API route not found.' });
  if (!req.accepts('html')) return res.status(404).type('text/plain').send('Resource not found.');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(resolve(distDir, 'index.html'), error => { if (error) next(error); });
});
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error instanceof Error && error.message === 'Origin not allowed by CORS') return res.status(403).json({ error: 'Origin not allowed.' });
  const status = typeof error === 'object' && error !== null && 'status' in error && typeof (error as {status?: unknown}).status === 'number'
    ? (error as {status: number}).status : 500;
  console.error('API/static error:', error instanceof Error ? error.message : error);
  return res.status(status === 404 ? 404 : 500).type('text/plain').send(status === 404 ? 'Requested file was not found.' : 'Unexpected server error.');
});
app.listen(port, '0.0.0.0', () => console.log('Rwanda AI Agent API listening on port ' + port + ' with Gemini ' + GEMINI_MODEL));
