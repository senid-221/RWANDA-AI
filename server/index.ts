import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { resolve } from 'node:path';
const app = express();
const port = Number(process.env.PORT || 3001);
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',').map(v => v.trim());
app.disable('x-powered-by');
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin(origin, callback) { if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) return callback(null, true); return callback(new Error('Origin not allowed by CORS')); } }));
app.use(express.json({ limit: '1mb' }));
app.use('/api/', rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false }));
app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'rwanda-ai-api', timestamp: new Date().toISOString(), aiConfigured: Boolean(process.env.AI_API_KEY && process.env.AI_BASE_URL) }));
app.post('/api/chat', async (req, res) => {
 const { messages, language } = req.body ?? {};
 if (!Array.isArray(messages) || messages.length === 0 || messages.length > 30) return res.status(400).json({ error: 'messages must be a non-empty array with at most 30 entries.' });
 const safeMessages = [];
 for (const item of messages) {
  if (!item || !['user','assistant'].includes(item.role) || typeof item.content !== 'string') return res.status(400).json({ error: 'Each message must have a valid role and text content.' });
  safeMessages.push({ role: item.role, content: item.content.slice(0, 12000) });
 }
 if (!safeMessages.some(m => m.role === 'user')) return res.status(400).json({ error: 'At least one user message is required.' });
 const apiKey = process.env.AI_API_KEY;
 const baseUrl = (process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
 const model = process.env.AI_MODEL || 'gpt-4o-mini';
 if (!apiKey) return res.status(503).json({ error: 'AI provider is not configured yet.', code: 'AI_PROVIDER_NOT_CONFIGURED', setup: 'Set AI_API_KEY, AI_BASE_URL and AI_MODEL in the server environment.' });
 const systemPrompt = ['You are Rwanda AI, a helpful assistant for people in Rwanda and the wider East African region.','Understand and respond naturally in Kinyarwanda, English, or French. Prefer the language used by the user.','Be practical, respectful, clear, and culturally aware. Do not invent local laws, public-service details, prices, or contact information.','For medical, legal, financial, and other high-impact topics, provide general information, explain uncertainty, and encourage qualified local professional support.',language ? 'The requested response language is: ' + String(language).slice(0,40) + '.' : ''].filter(Boolean).join('\n');
 try {
  const upstream = await fetch(baseUrl + '/chat/completions', { method:'POST', headers:{ Authorization:'Bearer '+apiKey, 'Content-Type':'application/json' }, body:JSON.stringify({ model, messages:[{role:'system',content:systemPrompt},...safeMessages], temperature:0.4 }), signal:AbortSignal.timeout(60000) });
  const payload = await upstream.json().catch(() => ({}));
  if (!upstream.ok) { console.error('AI provider returned',upstream.status,payload?.error?.message || 'unknown error'); return res.status(502).json({error:'AI provider request failed. Check server provider settings.',code:'AI_UPSTREAM_ERROR'}); }
  const reply = payload?.choices?.[0]?.message?.content;
  if (!reply) return res.status(502).json({error:'AI provider returned an empty response.'});
  return res.json({reply,model});
 } catch (error) { console.error('AI request failed:',error instanceof Error ? error.message : 'unknown error'); return res.status(502).json({error:'Could not reach the AI provider. Please try again.'}); }
});
app.use(express.static(resolve(process.cwd(), 'dist')));
app.get('*', (_req, res, next) => res.sendFile(resolve(process.cwd(), 'dist', 'index.html'), error => { if (error) next(error); }));
app.use((error, _req, res, _next) => { if (error instanceof Error && error.message === 'Origin not allowed by CORS') return res.status(403).json({error:'Origin not allowed.'}); console.error('API error:',error instanceof Error ? error.message : error); return res.status(500).json({error:'Unexpected server error.'}); });
app.listen(port,'0.0.0.0',() => console.log('Rwanda AI API listening on port '+port));
