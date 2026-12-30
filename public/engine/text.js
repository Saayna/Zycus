// Segmentation and number parsing: the plumbing both readers depend on.
export const normalize = (s) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\u00a0/g, ' ');
export const squash = (s) => normalize(s).replace(/\s+/g, ' ').trim().toLowerCase();

/** If handed a whole "sample pack", keep only the agreement itself (never the answer key). */
export function extractContract(raw) {
  const lines = raw.replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
  const start = lines.findIndex((l) => /^[A-Z][A-Z &\-]{4,}AGREEMENT$/.test(l));
  let body = start >= 0 ? lines.slice(start) : lines;
  const end = body.findIndex((l) => /^(\d+\.\s*)?(what your agent should catch|note$)/i.test(l));
  if (end >= 0) body = body.slice(0, end);
  return body.join('\n');
}

/** Split into numbered clauses. Text before the first number is the preamble (num 0). */
export function segment(contract) {
  const clauses = [];
  let current = { num: 0, title: 'Preamble', heading: '', body: '' };
  for (const line of contract.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const m = line.match(/^(?:(?:section|clause|article)\s+)?(\d{1,2})[.)]\s+([^.:]{2,60}?)(?:[.:](?:\s+|$)|$)(.*)$/i);
    if (m) {
      if (current.heading || current.body) clauses.push(current);
      current = { num: Number(m[1]), title: m[2].trim(), heading: line.slice(0, line.length - m[3].length).trim(), body: m[3].trim() };
    } else current.body += (current.body ? '\n' : '') + line;
  }
  clauses.push(current);
  // Word auto-numbering is not part of the text: fall back to one clause per paragraph.
  if (!clauses.some((c) => c.num)) {
    const lines = contract.split('\n').map((l) => l.trim()).filter(Boolean);
    return lines.map((l, index) => ({ num: index, title: index ? `Paragraph ${index}` : 'Preamble', heading: '', body: l, index }));
  }
  return clauses.map((c, index) => ({ ...c, index }));
}

export const sentences = (text) =>
  (text.replace(/\n/g, ' ').match(/(?:[^.;!?]|\.(?=\d)|(?<=\b(?:Pvt|Ltd|Inc|No|Co))\.)+[.;!?]*/g) || []).map((s) => s.trim()).filter(Boolean);

const UNITS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

export function wordsToNumber(phrase) {
  let total = 0, seen = false;
  for (const w of phrase.toLowerCase().split(/[\s-]+/)) {
    if (w in UNITS) { total += UNITS[w]; seen = true; }
    else if (w in TENS) { total += TENS[w]; seen = true; }
    else if (w === 'hundred') { total = (total || 1) * 100; seen = true; }
    else if (w !== 'and') return null;
  }
  return seen ? total : null;
}

const WORD = `(?:${[...Object.keys(TENS), ...Object.keys(UNITS).reverse(), 'hundred'].join('|')})`;
const QUANTITY = new RegExp(
  `(?:\\b(${WORD}(?:[\\s-]+(?:and\\s+)?${WORD})*)(?:\\s*\\(\\s*(\\d+)\\s*\\))?|\\b(\\d+)(?:\\s*\\(\\s*([a-z][a-z\\s-]*?)\\s*\\))?)` +
  `[\\s-]*(business|working|calendar)?[\\s-]*(days?|weeks?|months?|years?)\\b`, 'gi');

/** Every "<number> <unit>" in the text: "7 days", "seven (7) days", "THREE (3) MONTHS", "one year". */
export function quantities(text) {
  return [...text.matchAll(QUANTITY)].map((m) => {
    const [raw, words, digitsAfter, digits, wordsAfter, dayKind, unit] = m;
    const fromWords = words ?? wordsAfter;
    const w = fromWords ? wordsToNumber(fromWords) : null;
    const d = digits ?? digitsAfter;
    const value = d != null ? Number(d) : w;
    return {
      raw, value, unit: unit.toLowerCase().replace(/s$/, ''), index: m.index,
      mismatch: d != null && w != null && Number(d) !== w,
      businessDays: /business|working/i.test(dayKind || ''),
    };
  }).filter((q) => q.value != null);
}

export const toDays = (q) => q.value * { day: 1, week: 7, month: 30, year: 365 }[q.unit];
