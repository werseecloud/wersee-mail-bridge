export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function decodeEntity(entity) {
  const normalized = entity.toLowerCase();
  const named = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    ndash: '–',
    mdash: '—',
    hellip: '…',
  };
  if (Object.hasOwn(named, normalized)) return named[normalized];
  if (/^#\d+$/.test(normalized)) {
    const codePoint = Number.parseInt(normalized.slice(1), 10);
    return Number.isSafeInteger(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
      ? String.fromCodePoint(codePoint)
      : '�';
  }
  if (/^#x[0-9a-f]+$/.test(normalized)) {
    const codePoint = Number.parseInt(normalized.slice(2), 16);
    return Number.isSafeInteger(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
      ? String.fromCodePoint(codePoint)
      : '�';
  }
  return `&${entity};`;
}

export function htmlToPlainText(value) {
  const html = String(value ?? '');
  if (!html) return '';
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|head|svg|math|iframe|object|embed|form)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<(br|hr)\b[^>]*>/gi, '\n')
    .replace(/<\/(p|div|section|article|header|footer|main|aside|nav|h[1-6]|li|tr|table|blockquote)\s*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&([a-zA-Z]+|#\d+|#x[0-9a-fA-F]+);/g, (_match, entity) => decodeEntity(entity))
    .replace(/\r/g, '')
    .replace(/[\t\f\v ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function truncateText(value, maxCharacters) {
  const text = String(value ?? '');
  if (text.length <= maxCharacters) return { text, truncated: false };
  return {
    text: `${text.slice(0, Math.max(0, maxCharacters - 80))}\n\n[Weergave afgekapt; download het originele .eml-bestand voor de volledige inhoud.]`,
    truncated: true,
  };
}

export function safeFilename(value, fallback = 'attachment') {
  const cleaned = String(value ?? '')
    .replace(/[\r\n\0]/g, '')
    .replace(/[\\/<>:\"|?*\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 180);
  return cleaned || fallback;
}

export function safeMediaType(value, fallback = 'application/octet-stream') {
  const candidate = String(value ?? '').trim().toLowerCase();
  return /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+(?:\s*;\s*charset=[a-z0-9._-]+)?$/.test(candidate)
    ? candidate
    : fallback;
}

function encodeRfc5987(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (character) =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

export function contentDisposition(filename) {
  const safe = safeFilename(filename);
  const ascii = safe.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeRfc5987(safe)}`;
}

