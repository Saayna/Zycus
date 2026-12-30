// Drafts the replacement language. Surgical where a value is wrong; whole-sentence where the deal is wrong.
import { CONFIG } from './playbook.js';
import { sentences } from './text.js';

const WORDS = { 12: 'twelve', 30: 'thirty' };
/** Rewrite "7 days" / "seven (7) days" / "THREE (3) MONTHS" in the style the contract already uses. */
function restyle(raw, n, unit) {
  const net = raw.match(/^(net[\s-]*)/i);
  if (net) return `${net[1]}${n}`;
  if (/(?:due|payable)/i.test(raw)) return `${raw.split(' ')[0]} within ${n} days of receipt`;
  const hasParen = /\(/.test(raw);
  const out = hasParen || !/\d/.test(raw) ? `${WORDS[n]} (${n}) ${unit}s` : `${n}${/\d-[a-z]/i.test(raw) ? '-' + unit : ' ' + unit + 's'}`;
  return raw === raw.toUpperCase() ? out.toUpperCase() : out;
}
const swap = (f, n, unit) => ({ type: 'replace', clause: f.clause, find: f.raw, replace: restyle(f.raw, n, unit), within: f.quote });

const caps = (clause, text) => {
  const letters = clause.body.replace(/[^A-Za-z]/g, '');
  return letters && letters.replace(/[^A-Z]/g, '').length / letters.length > 0.8 ? text.toUpperCase() : text;
};
/** Replace every sentence on the topic with model language, keeping unrelated sentences. */
function rewrite(clause, topic, language) {
  const hits = sentences(clause.body).filter((s) => topic.test(s));
  if (!hits.length) return [{ type: 'append', clause: clause.index, text: language }];
  return hits.map((s, i) => ({ type: 'replace', clause: clause.index, find: s, replace: i === 0 ? language : '' }));
}
const append = (clause, text) => ({ type: 'append', clause: clause.index, text: caps(clause, text) });

export const LANGUAGE = {
  termination: `Either party may terminate this Agreement for convenience upon at least ${CONFIG.minTerminationDays} days' prior written notice.`,
  renewalNotice: `Either party may elect not to renew by giving written notice at least ${CONFIG.minRenewalNoticeDays} days before the end of the then-current term.`,
  renewalFree: 'Either party may cancel any renewal by giving such notice, without penalty, fee or other charge.',
  payment: `Customer shall pay all undisputed invoiced amounts within ${CONFIG.minPaymentDays} days of receipt of a valid invoice.`,
  liability: `EACH PARTY'S TOTAL AGGREGATE LIABILITY UNDER THIS AGREEMENT, WHETHER IN CONTRACT, TORT, OR OTHERWISE, SHALL NOT EXCEED THE FEES PAID BY CUSTOMER IN THE TWELVE (12) MONTHS PRECEDING THE CLAIM.`,
  damages: 'IN NO EVENT SHALL EITHER PARTY BE LIABLE FOR ANY INDIRECT, INCIDENTAL, OR CONSEQUENTIAL DAMAGES.',
  indemnity: "Each party shall indemnify, defend, and hold harmless the other party, its officers, directors and employees from and against any third-party claims, damages, liabilities, and reasonable expenses to the extent arising from the indemnifying party's breach of this Agreement, negligence or willful misconduct, violation of applicable law, or infringement of third-party intellectual property rights.",
  data: 'All data processed under this Agreement, including all insights and derivative works generated from it, is and shall remain the exclusive property of Customer (or its customer, where applicable). Vendor may use such data solely to provide the services under this Agreement and for no other purpose.',
  law: `This Agreement shall be governed by and construed in accordance with the laws of ${CONFIG.preferredLaw}, without regard to its conflict of law principles, and the parties consent to the exclusive jurisdiction of the courts located there.`,
};

export function draft(ruleKey, ctx) {
  const { clause, facts } = ctx;
  if (!clause) return [];
  switch (ruleKey) {
    case 'termination': {
      const bad = (facts.termination_days || []).filter((f) => f.value < CONFIG.minTerminationDays && f.raw);
      return bad.length ? bad.map((f) => swap(f, CONFIG.minTerminationDays, 'day')) : [append(clause, LANGUAGE.termination)];
    }
    case 'renewal': {
      const bad = (facts.renewal_notice_days || []).filter((f) => f.value < CONFIG.minRenewalNoticeDays && f.raw);
      const edits = bad.map((f) => swap(f, CONFIG.minRenewalNoticeDays, 'day'));
      if (!facts.renewal_notice_days) edits.push(append(clause, LANGUAGE.renewalNotice));
      if (facts.renewal_penalty?.[0].value !== 'free') edits.push(append(clause, LANGUAGE.renewalFree));
      return edits;
    }
    case 'payment': {
      const bad = (facts.payment_days || []).filter((f) => f.value < CONFIG.minPaymentDays && f.raw);
      return bad.length ? bad.map((f) => swap(f, CONFIG.minPaymentDays, 'day')) : [append(clause, LANGUAGE.payment)];
    }
    case 'liability': {
      const edits = rewrite(clause, /liability[^]*(?:exceed|limited|capped)|unlimited/i, LANGUAGE.liability);
      if (facts.damages_exclusion) edits.push(...rewrite(clause, /in no event/i, LANGUAGE.damages));
      return edits;
    }
    case 'indemnity': return rewrite(clause, /indemnif|harmless/i, LANGUAGE.indemnity);
    case 'data': return rewrite(clause, /\bdata\b/i, LANGUAGE.data);
    case 'law': return rewrite(clause, /govern|jurisdiction|courts/i, LANGUAGE.law);
    default: return [];
  }
}

/** Apply edits to clause bodies. Returns new clauses; the originals are untouched. */
export function applyEdits(clauses, edits) {
  return clauses.map((c) => {
    let body = c.body;
    for (const e of edits.filter((x) => x.clause === c.index)) {
      if (e.type === 'append') { body = `${body} ${e.text}`.trim(); continue; }
      const from = e.within ? body.indexOf(e.within) : 0;
      const at = body.indexOf(e.find, Math.max(from, 0));
      if (at >= 0) body = body.slice(0, at) + e.replace + body.slice(at + e.find.length);
    }
    return { ...c, body: body.replace(/ {2,}/g, ' ').trim() };
  });
}

/** Word-level diff, used by both the screen and the Word tracked changes. */
export function diffWords(a, b) {
  const x = a.match(/\s+|[\w$%]+|[^\s\w$%]/g) || [], y = b.match(/\s+|[\w$%]+|[^\s\w$%]/g) || [];
  const L = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const ops = [];
  let i = 0, j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) { ops.push(['=', x[i]]); i++; j++; }
    else if (i < x.length && (j >= y.length || L[i + 1][j] >= L[i][j + 1])) ops.push(['-', x[i++]]);
    else ops.push(['+', y[j++]]);
  }
  // Group each changed run into one deletion + one insertion so it reads like a lawyer's redline.
  const out = [];
  let del = '', ins = '';
  const flush = () => { if (del) out.push(['-', del]); if (ins) out.push(['+', ins]); del = ins = ''; };
  ops.forEach(([op, t], k) => {
    const gap = op === '=' && /^\s+$/.test(t) && (del || ins) && ops[k + 1] && ops[k + 1][0] !== '=';
    if (gap) { del += t; ins += t; }
    else if (op === '-') del += t;
    else if (op === '+') ins += t;
    else { flush(); if (out.length && out.at(-1)[0] === '=') out.at(-1)[1] += t; else out.push(['=', t]); }
  });
  flush();
  return out;
}
