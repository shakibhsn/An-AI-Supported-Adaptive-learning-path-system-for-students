import { Request, Response } from 'express';
import { CompareMessage, CompareProviderId, getProviderStatus, runComparison } from '../services/aiCompare.service';

const MAX_TEXT = 8000;
const MAX_HISTORY_TURNS = 20;

// GET /api/ai-compare/status - which providers are configured (booleans and
// model names only; never keys).
export async function status(_req: Request, res: Response) {
  return res.json(getProviderStatus());
}

// POST /api/ai-compare/run  { system, user, history?, maxTokens?, temperature?, providers? }
// Sends the SAME input to each selected provider and returns both results
// side by side. Nothing is written to the database and nothing here can
// influence assessments, mastery, unlocks or the learning path.
export async function run(req: Request, res: Response) {
  const body = req.body as {
    system?: unknown; user?: unknown; history?: unknown; maxTokens?: unknown; temperature?: unknown; providers?: unknown;
  };

  if (typeof body.system !== 'string' || !body.system.trim()) return res.status(400).json({ error: 'system is required.' });
  if (typeof body.user !== 'string' || !body.user.trim()) return res.status(400).json({ error: 'user is required.' });
  if (body.system.length > MAX_TEXT || body.user.length > MAX_TEXT) return res.status(400).json({ error: `system/user too long (max ${MAX_TEXT} chars).` });

  let history: CompareMessage[] = [];
  if (body.history !== undefined) {
    if (!Array.isArray(body.history) || body.history.length > MAX_HISTORY_TURNS) return res.status(400).json({ error: `history must be an array of at most ${MAX_HISTORY_TURNS} turns.` });
    for (const m of body.history as { role?: unknown; content?: unknown }[]) {
      if ((m?.role !== 'user' && m?.role !== 'assistant') || typeof m.content !== 'string' || m.content.length > MAX_TEXT) {
        return res.status(400).json({ error: 'each history item needs role "user"|"assistant" and string content.' });
      }
      history.push({ role: m.role, content: m.content });
    }
  }

  const providers: CompareProviderId[] = Array.isArray(body.providers) && body.providers.length > 0
    ? (body.providers as unknown[]).filter((p): p is CompareProviderId => p === 'groq' || p === 'gemini')
    : ['groq', 'gemini'];
  if (providers.length === 0) return res.status(400).json({ error: 'providers must include "groq" and/or "gemini".' });

  const maxTokens = Math.min(4000, Math.max(100, Number(body.maxTokens) || 1500));
  const temperature = typeof body.temperature === 'number' ? Math.min(1, Math.max(0, body.temperature)) : 0.4; // 0.4 = production's value

  const results = await runComparison({ system: body.system, history, user: body.user, maxTokens, temperature }, [...new Set(providers)]);
  return res.json({ request: { maxTokens, temperature, historyTurns: history.length, providers }, results });
}
