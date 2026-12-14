import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { resolve } from 'node:path';

const app = express();
const port = Number(process.env.PORT || 3001);
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',').map(value => value.trim());
const GEMINI_API_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';

app.disable('x-powered-by');
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error('Origin not allowed by CORS'));
  },
}));
app.use(express.json({ limit: '1mb' }));
app.use('/api/', rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false }));

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'rwanda-ai-api',
    provider: 'Google Gemini',
    model: GEMINI_MODEL,
    timestamp: new Date().toISOString(),
    aiConfigured: Boolean(process.env.GEMINI_API_KEY),
  });
});

app.post('/api/chat', async (req, res) => {
  const { messages, previousInteractionId, language } = req.body ?? {};
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 30) {
    return res.status(400).json({ error: 'messages must be a non-empty array with at most 30 entries.' });
  }

  const safeMessages: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const item of messages) {
    if (!item || !['user', 'assistant'].includes(item.role) || typeof item.content !== 'string') {
      return res.status(400).json({ error: 'Each message must have a valid role and text content.' });
    }
    safeMessages.push({ role: item.role, content: item.content.slice(0, 12_000) });
  }
  const latestUserMessage = [...safeMessages].reverse().find(message => message.role === 'user');
  if (!latestUserMessage) return res.status(400).json({ error: 'At least one user message is required.' });
  if (previousInteractionId !== undefined && (typeof previousInteractionId !== 'string' || previousInteractionId.length > 200)) {
    return res.status(400).json({ error: 'Invalid conversation reference.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: 'Gemini has not been configured on the server yet.',
      code: 'GEMINI_NOT_CONFIGURED',
      setup: 'Add GEMINI_API_KEY to the server environment variables.',
    });
  }

  const systemInstruction = [
    'You are Rwanda AI, a practical, respectful AI assistant designed to help people in Rwanda and the wider East African region.',
    'Understand and respond naturally in Kinyarwanda, English, or French. Prefer the language used by the user.',
    'Help with software development, education, agriculture, health information, entrepreneurship, public information, and everyday problem solving.',
    'For Rwanda-specific facts, laws, public services, prices, or contact details, do not guess. Clearly say when information needs verification from an official source.',
    'For medical, legal, financial, and other high-impact topics, provide general information, explain uncertainty, and encourage qualified local professional support.',
    'When helping with code, give actionable steps and explain important changes. Never claim to have changed files, run commands, or deployed software unless a connected tool actually did so.',
    language ? 'Requested response language: ' + String(language).slice(0, 40) : '',
  ].filter(Boolean).join('\n');

  try {
    const upstream = await fetch(GEMINI_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        model: GEMINI_MODEL,
        input: latestUserMessage.content,
        system_instruction: systemInstruction,
        ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
      }),
      signal: AbortSignal.timeout(60_000),
    });

    const payload = await upstream.json().catch(() => ({})) as {
      id?: string;
      output_text?: string;
      steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
      error?: { message?: string; status?: string };
    };

    if (!upstream.ok) {
      console.error('Gemini API returned', upstream.status, payload.error?.status || 'unknown error');
      return res.status(502).json({
        error: 'Gemini could not complete the request. Check the API key, model access, and Google AI Studio project.',
        code: 'GEMINI_UPSTREAM_ERROR',
      });
    }

    const outputStep = [...(payload.steps || [])].reverse().find(step => step.type === 'model_output');
    const stepText = outputStep?.content?.filter(part => part.type === 'text').map(part => part.text || '').join('');
    const reply = payload.output_text || stepText;
    if (!reply) return res.status(502).json({ error: 'Gemini returned an empty response.' });
    return res.json({ reply, interactionId: payload.id, model: GEMINI_MODEL, provider: 'Google Gemini' });
  } catch (error) {
    console.error('Gemini request failed:', error instanceof Error ? error.message : 'unknown error');
    return res.status(502).json({ error: 'Could not reach Google Gemini. Please try again.' });
  }
});

app.use(express.static(resolve(process.cwd(), 'dist')));
app.get('*', (_req, res, next) => {
  res.sendFile(resolve(process.cwd(), 'dist', 'index.html'), error => {
    if (error) next(error);
  });
});
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error instanceof Error && error.message === 'Origin not allowed by CORS') return res.status(403).json({ error: 'Origin not allowed.' });
  console.error('API error:', error instanceof Error ? error.message : error);
  return res.status(500).json({ error: 'Unexpected server error.' });
});

app.listen(port, '0.0.0.0', () => {
  console.log(`Rwanda AI API listening on port ${port} using Google Gemini (${GEMINI_MODEL})`);
});
