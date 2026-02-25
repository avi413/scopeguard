function normalizeChar(ch) {
  if (ch === '“' || ch === '”') return '"';
  if (ch === '‘' || ch === '’') return "'";
  return ch;
}

function normalizeForMatch(input) {
  const src = input || '';
  const chars = [];
  const map = [];
  let lastWasSpace = false;

  for (let i = 0; i < src.length; i += 1) {
    const raw = normalizeChar(src[i]);
    const isSpace = /\s/.test(raw);

    if (isSpace) {
      if (chars.length > 0 && !lastWasSpace) {
        chars.push(' ');
        map.push(i);
      }
      lastWasSpace = true;
      continue;
    }

    chars.push(raw);
    map.push(i);
    lastWasSpace = false;
  }

  if (chars[chars.length - 1] === ' ') {
    chars.pop();
    map.pop();
  }

  return { text: chars.join(''), map };
}

function matchInNormalized(fullText, quote) {
  const hay = normalizeForMatch(fullText);
  const needle = normalizeForMatch(quote).text.trim();
  if (!needle) return null;

  const idx = hay.text.indexOf(needle);
  if (idx === -1) return null;

  const start = hay.map[idx];
  const end = hay.map[idx + needle.length - 1];
  if (start == null || end == null) return null;
  return { start, end: end + 1 };
}

function matchByTokens(fullText, quote) {
  const hay = normalizeForMatch(fullText);
  const needle = normalizeForMatch(quote).text.trim();
  if (!needle) return null;

  const tokens = needle.split(' ').filter((token) => token.length >= 3);
  if (tokens.length < 2) return null;

  const head = tokens[0];
  const tail = tokens[tokens.length - 1];
  let from = 0;

  while (from < hay.text.length) {
    const headIdx = hay.text.indexOf(head, from);
    if (headIdx === -1) return null;

    const tailSearchStart = headIdx + head.length;
    const maxWindow = Math.min(needle.length * 2, 450);
    const tailIdx = hay.text.indexOf(tail, tailSearchStart);

    if (tailIdx !== -1 && tailIdx - headIdx <= maxWindow) {
      const start = hay.map[headIdx];
      const end = hay.map[tailIdx + tail.length - 1];
      if (start != null && end != null) {
        return { start, end: end + 1 };
      }
    }

    from = headIdx + 1;
  }

  return null;
}

export function findQuoteOffsets(fullText, quote) {
  const text = fullText || '';
  const q = quote || '';
  if (!text || !q) return null;

  const exact = text.indexOf(q);
  if (exact !== -1) return { start: exact, end: exact + q.length };

  return matchInNormalized(text, q) || matchByTokens(text, q);
}

export function escapeHtml(input) {
  return (input || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

export function applyHighlights(fullText, spans) {
  if (!Array.isArray(spans) || spans.length === 0) {
    return escapeHtml(fullText || '');
  }

  const sorted = spans
    .filter(Boolean)
    .map(({ start, end }) => ({
      start: Math.max(0, start),
      end: Math.max(0, end),
    }))
    .filter((span) => span.end > span.start)
    .sort((a, b) => a.start - b.start);

  const merged = [];
  for (const span of sorted) {
    const last = merged[merged.length - 1];
    if (!last || span.start > last.end) {
      merged.push({ ...span });
    } else {
      last.end = Math.max(last.end, span.end);
    }
  }

  let out = '';
  let cursor = 0;
  for (const span of merged) {
    out += escapeHtml(fullText.slice(cursor, span.start));
    out += `<mark>${escapeHtml(fullText.slice(span.start, span.end))}</mark>`;
    cursor = span.end;
  }
  out += escapeHtml(fullText.slice(cursor));
  return out;
}
