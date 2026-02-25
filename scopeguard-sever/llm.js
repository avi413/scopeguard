import OpenAI from 'openai';
import dotenv from 'dotenv';
import { AnalysisSchema } from './schema.js';

dotenv.config();

const MODEL = process.env.OPENAI_MODEL || 'gpt-4.1-mini';

const SYSTEM = `
You are ScopeGuard AI.
Task: analyze client-facing proposals/SOW/contracts to find scope and payment ambiguity.
Return ONLY valid JSON matching the provided schema. No markdown. No extra keys.
Quotes must be exact excerpts from the document.
Fixes must be rewritten clauses that reduce ambiguity and protect the provider.
`;

let client;

function getClient() {
  if (!client) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new Error(
        'OPENAI_API_KEY is not set. Add it to .env or export it in your shell.',
      );
    }
    client = new OpenAI({ apiKey });
  }
  return client;
}

function buildUserPrompt(text) {
  return `
Return a JSON object with:
- risk_score (0-100)
- summary (1-3 sentences)
- missing_sections (array of strings)
- issues (array of {type, severity(1-10), quote, explanation, fix})

Rules:
- type MUST be exactly one of: Payment | Scope | Timeline | Legal | Ambiguity | Other
- quote MUST be copied verbatim from the document (short excerpt).
- If payment terms are missing or vague -> include a Payment issue severity >= 8.
- If revisions/change requests are missing -> include a Scope issue severity >= 7.
- Prefer <= 10 issues, keep only highest-impact items.

DOCUMENT:
"""
${text}
"""
`;
}

function normalizeIssueType(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return 'Other';
  if (raw.includes('payment') || raw.includes('invoice') || raw.includes('billing'))
    return 'Payment';
  if (raw.includes('scope') || raw.includes('revision') || raw.includes('change'))
    return 'Scope';
  if (raw.includes('timeline') || raw.includes('deadline') || raw.includes('delay'))
    return 'Timeline';
  if (
    raw.includes('legal') ||
    raw.includes('liability') ||
    raw.includes('indemn') ||
    raw.includes('termination')
  ) {
    return 'Legal';
  }
  if (raw.includes('ambigu') || raw.includes('unclear') || raw.includes('vague'))
    return 'Ambiguity';
  return 'Other';
}

function normalizeAnalysis(raw) {
  const risk = Number(raw?.risk_score);
  const issues = Array.isArray(raw?.issues) ? raw.issues : [];

  return {
    risk_score: Number.isFinite(risk) ? Math.max(0, Math.min(100, risk)) : 50,
    summary: String(raw?.summary || '').trim(),
    missing_sections: Array.isArray(raw?.missing_sections)
      ? raw.missing_sections.map((item) => String(item)).filter(Boolean)
      : [],
    issues: issues.map((issue) => {
      const sev = Number(issue?.severity);
      return {
        type: normalizeIssueType(issue?.type),
        severity: Number.isFinite(sev) ? Math.max(1, Math.min(10, sev)) : 5,
        quote: String(issue?.quote || '').trim(),
        explanation: String(issue?.explanation || '').trim(),
        fix: String(issue?.fix || '').trim(),
      };
    }),
  };
}

async function createJsonResponse(text, promptOverride) {
  const prompt = promptOverride || buildUserPrompt(text);

  const resp = await getClient().responses.create({
    model: MODEL,
    input: [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: prompt },
    ],
    text: {
      format: { type: 'json_object' },
    },
  });

  return JSON.parse(resp.output_text);
}

export async function analyzeText(text) {
  try {
    const raw = await createJsonResponse(text);
    return AnalysisSchema.parse(normalizeAnalysis(raw));
  } catch (firstError) {
    try {
      const retryPrompt =
        'Return ONLY JSON that exactly matches this schema: ' +
        '{risk_score:number 0-100, summary:string, missing_sections:string[], issues:{type(Payment|Scope|Timeline|Legal|Ambiguity|Other), severity 1-10, quote, explanation, fix}[]}.' +
        '\nAnalyze the document again and obey the schema exactly.\n\nDOCUMENT:\n"""\n' +
        text +
        '\n"""';

      const rawRetry = await createJsonResponse(text, retryPrompt);
      return AnalysisSchema.parse(normalizeAnalysis(rawRetry));
    } catch (retryError) {
      const err = new Error(
        `LLM output validation failed: ${retryError?.message || firstError?.message || 'unknown error'}`,
      );
      err.cause = {
        first: firstError?.message,
        retry: retryError?.message,
      };
      throw err;
    }
  }
}
