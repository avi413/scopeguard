import express from 'express';
import cors from 'cors';
import multer from 'multer';
import dotenv from 'dotenv';
import { createRequire } from 'module';
import { randomUUID } from 'crypto';
import { analyzeText } from './llm.js';
import { applyHighlights, findQuoteOffsets } from './highlight.js';

dotenv.config();

const require = createRequire(import.meta.url);
const { PDFParse } = require('pdf-parse');

const app = express();
const PORT = process.env.PORT || 3001;
const MIN_CHARS = 200;
const MAX_CHARS = 12000;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const rateBuckets = new Map();

app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

app.use((req, res, next) => {
  req.requestId = randomUUID();
  res.setHeader('x-request-id', req.requestId);
  next();
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES },
});

function preprocessText(input) {
  return (input || '')
    .replaceAll('\r\n', '\n')
    .replaceAll('\r', '\n')
    .replace(/-\n(?=\w)/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function getRiskLevel(score) {
  if (score >= 70) return 'High';
  if (score >= 40) return 'Medium';
  return 'Low';
}

function missingSectionPriority(section) {
  const s = (section || '').toLowerCase();
  if (s.includes('payment') || s.includes('invoice')) return 10;
  if (s.includes('scope') || s.includes('revision') || s.includes('change')) return 9;
  if (s.includes('timeline') || s.includes('deadline') || s.includes('delay')) return 8;
  if (s.includes('liability') || s.includes('indemn') || s.includes('legal')) return 8;
  return 6;
}

function buildTopActions(analysis) {
  const issueActions = (analysis.issues || []).map((issue) => ({
    priority: issue.severity,
    title: `${issue.type}: ${issue.fix.slice(0, 120)}${issue.fix.length > 120 ? '...' : ''}`,
    rationale: issue.explanation,
    source: 'issue',
  }));

  const missingActions = (analysis.missing_sections || []).map((section) => ({
    priority: missingSectionPriority(section),
    title: `Add missing section: ${section}`,
    rationale: `Document does not clearly define ${section}.`,
    source: 'missing_section',
  }));

  return [...issueActions, ...missingActions]
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 3);
}

function buildFixAllClauses(issues) {
  const unique = [];
  const seen = new Set();

  for (const issue of issues || []) {
    const fix = (issue.fix || '').trim();
    if (!fix) continue;
    if (seen.has(fix)) continue;
    seen.add(fix);
    unique.push(fix);
  }

  return unique.join('\n\n');
}

async function extractPdfText(buffer) {
  const parser = new PDFParse({ data: buffer });
  try {
    const parsed = await parser.getText();
    return preprocessText(parsed?.text || '');
  } finally {
    await parser.destroy();
  }
}

function getClientIp(req) {
  return (
    req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
    req.socket?.remoteAddress ||
    'unknown'
  );
}

function rateLimitAnalyze(req, res, next) {
  const key = getClientIp(req);
  const now = Date.now();
  const bucket = rateBuckets.get(key);

  if (!bucket || now - bucket.windowStart >= RATE_LIMIT_WINDOW_MS) {
    rateBuckets.set(key, { windowStart: now, count: 1 });
    return next();
  }

  bucket.count += 1;
  const retryAfterSec = Math.ceil(
    (RATE_LIMIT_WINDOW_MS - (now - bucket.windowStart)) / 1000,
  );

  if (bucket.count > RATE_LIMIT_MAX_REQUESTS) {
    res.setHeader('retry-after', String(retryAfterSec));
    return res.status(429).json({
      error: 'Rate limit exceeded. Try again shortly.',
      request_id: req.requestId,
    });
  }

  return next();
}

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.post('/analyze', rateLimitAnalyze, upload.single('file'), async (req, res) => {
  try {
    const pastedText = preprocessText(req.body?.text || '');
    let text = pastedText;

    if (!pastedText && !req.file) {
      return res.status(400).json({
        error: 'Provide either `text` or a `file` (PDF).',
        request_id: req.requestId,
      });
    }

    if (!text && req.file) {
      if (req.file.mimetype !== 'application/pdf') {
        return res.status(400).json({
          error: 'Only PDF files are supported.',
          request_id: req.requestId,
        });
      }

      text = await extractPdfText(req.file.buffer);
    }

    if (!text || text.length < MIN_CHARS) {
      return res.status(400).json({
        error: `Document too short. Provide at least ${MIN_CHARS} characters.`,
        request_id: req.requestId,
      });
    }

    const safeText = text.slice(0, MAX_CHARS);
    console.log(
      `[${req.requestId}] analyze:start chars=${text.length} truncated=${text.length > MAX_CHARS}`,
    );
    const analysis = await analyzeText(safeText);

    const issuesWithOffsets = (analysis.issues || []).map((issue) => ({
      ...issue,
      offsets: findQuoteOffsets(safeText, issue.quote),
    }));

    const spans = issuesWithOffsets.map((issue) => issue.offsets).filter(Boolean);
    const highlighted_html = applyHighlights(safeText, spans);
    const risk_level = getRiskLevel(analysis.risk_score);
    const top_actions = buildTopActions(analysis);
    const fix_all_clauses = buildFixAllClauses(issuesWithOffsets);

    return res.json({
      success: true,
      request_id: req.requestId,
      extracted_chars: text.length,
      truncated: text.length > MAX_CHARS,
      risk_score: analysis.risk_score,
      risk_level,
      summary: analysis.summary,
      missing_sections: analysis.missing_sections,
      top_actions,
      issues: issuesWithOffsets,
      fix_all_clauses,
      highlighted_html,
    });
  } catch (err) {
    console.error(`[${req.requestId}] Analyze error:`, err);

    return res.status(500).json({
      error: 'Analysis failed',
      request_id: req.requestId,
      details: process.env.NODE_ENV === 'development' ? err.message : undefined,
    });
  }
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        error: `File too large. Max size is ${Math.floor(MAX_FILE_BYTES / (1024 * 1024))}MB.`,
        request_id: req.requestId,
      });
    }

    return res.status(400).json({
      error: `Upload error: ${err.message}`,
      request_id: req.requestId,
    });
  }

  console.error(`[${req.requestId}] Unhandled error:`, err);
  res.status(500).json({
    error: 'Internal server error',
    request_id: req.requestId,
  });
});

app.listen(PORT, () => {
  console.log(`API running on http://localhost:${PORT}`);
});
