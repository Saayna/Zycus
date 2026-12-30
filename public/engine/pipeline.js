// The orchestrator. Segment -> read twice -> ground -> reconcile -> judge -> redline -> re-check.
import { RULES, CONFIG } from './playbook.js';
import { extractContract, segment, sentences } from './text.js';
import { readRules } from './readerRules.js';
import { ground, overrideFlags, injectionPattern } from './verify.js';
import { draft, applyEdits } from './redline.js';

const FACTS_BY_RULE = {
  liability: ['cap_months', 'cap_scope', 'cap_uncapped', 'damages_exclusion'],
  termination: ['termination_days'], renewal: ['auto_renews', 'renewal_notice_days', 'renewal_penalty'],
  data: ['data_owner', 'vendor_data_use'], indemnity: ['indemnity'], payment: ['payment_days'], law: ['law'],
};
// The fact(s) on which the two readers must agree for each rule.
const PRIMARY = { liability: ['cap_months'], termination: ['termination_days'], renewal: ['renewal_notice_days'], data: ['data_owner'], indemnity: ['indemnity'], payment: ['payment_days'], law: ['law'] };

/** Deterministic judgment. Returns {violation: bool|null, summary, severity, mustReview[]} */
export function judge(key, f) {
  const nums = (k) => (f[k] || []).map((x) => x.value);
  const one = (k) => f[k]?.[0]?.value;
  const mustReview = [];
  const conflict = (k) => { if (new Set(nums(k)).size > 1) mustReview.push(`the contract states different values: ${[...new Set(nums(k))].join(' and ')}`); };

  if (key === 'termination' || key === 'payment' || key === 'renewal') {
    const k = { termination: 'termination_days', payment: 'payment_days', renewal: 'renewal_notice_days' }[key];
    const min = { termination: CONFIG.minTerminationDays, payment: CONFIG.minPaymentDays, renewal: CONFIG.minRenewalNoticeDays }[key];
    conflict(k);
    const lowest = nums(k).length ? Math.min(...nums(k)) : null;
    if (key === 'renewal') {
      if (one('auto_renews') === false) return { violation: false, summary: 'Contract does not auto-renew.', mustReview };
      if (!f.auto_renews) return { violation: null, summary: 'Renewal is mentioned but it is unclear whether it is automatic.', mustReview };
      const problems = [];
      if (lowest == null) problems.push('no non-renewal notice period found');
      else if (lowest < min) problems.push(`non-renewal notice is ${lowest} days (minimum ${min})`);
      if (one('renewal_penalty') === 'penalty') { problems.push('cancelling carries a penalty'); mustReview.push('penalty wording must be struck by a human'); }
      if (one('renewal_penalty') === 'silent') problems.push('it does not say cancellation is penalty-free');
      return { violation: problems.length > 0, summary: problems.length ? `Auto-renews: ${problems.join('; ')}.` : `Auto-renews with ${lowest} days' notice, penalty-free.`, severity: lowest != null && lowest < 15 ? 'escalate' : 'negotiate', mustReview };
    }
    if (lowest == null) return { violation: null, summary: 'Topic is present but no period could be read.', mustReview };
    const label = key === 'payment' ? `Payment due in ${lowest} days` : `Termination for convenience on ${lowest} days' notice`;
    return { violation: lowest < min, summary: `${label} (minimum ${min}).`, severity: key === 'payment' || lowest < 15 ? 'escalate' : 'negotiate', mustReview };
  }

  if (key === 'liability') {
    conflict('cap_months');
    const months = nums('cap_months').length ? Math.max(...nums('cap_months')) : null;
    if (f.cap_uncapped) return { violation: true, summary: 'Some liability is uncapped.', severity: 'escalate', mustReview: ['deciding which liabilities stay uncapped is a legal call'] };
    if (months == null) return { violation: null, summary: 'No cap expressed in months of fees was found.', mustReview };
    const scope = one('cap_scope');
    const problems = [];
    if (months > CONFIG.capMonths) problems.push(`cap is ${months} months, above the ${CONFIG.capMonths}-month ceiling`);
    if (months < CONFIG.capMonths) {
      problems.push(`cap is only ${months} months`);
      mustReview.push(`the playbook says "must not exceed ${CONFIG.capMonths} months", so ${months} months passes it literally, yet a low cap protects the vendor. Confirm whether 12 is a ceiling or a target`);
    }
    if (scope === 'vendor_only') { problems.push("only the vendor's liability is capped, leaving Zycus's uncapped"); mustReview.push('making the cap mutual changes the deal, not just a number'); }
    if (f.damages_exclusion) problems.push('only the vendor is shielded from consequential damages');
    return { violation: problems.length > 0, summary: problems.length ? `${problems.join('; ')}.`.replace(/^./, (c) => c.toUpperCase()) : `Cap of ${months} months is within the playbook.`, severity: 'escalate', mustReview };
  }

  if (key === 'indemnity') {
    const v = one('indemnity');
    if (v === 'mutual') return { violation: false, summary: 'Indemnity is stated as mutual.', mustReview: ['check that both sides cover comparable risks: "mutual" wording can still be lopsided'] };
    if (v === 'customer_only' || v === 'vendor_only') return { violation: true, summary: `Indemnity is one-sided: only ${v === 'customer_only' ? 'Customer (Zycus)' : 'Vendor'} indemnifies.`, severity: 'escalate', mustReview };
    return { violation: null, summary: 'Indemnity is present but its direction is unclear.', mustReview };
  }

  if (key === 'data') {
    conflict('data_owner');
    const v = one('data_owner');
    if (v == null) return { violation: null, summary: 'Data is mentioned but ownership is never stated.', mustReview };
    if (v !== 'customer' || f.data_owner.some((x) => x.value !== 'customer')) return { violation: true, summary: `Data ownership is ${v === 'customer' ? 'contradictory' : v}${f.vendor_data_use ? ' and Vendor may reuse it for its own products' : ''}.`, severity: 'escalate', mustReview };
    if (f.vendor_data_use) return { violation: true, summary: 'Customer owns the data but Vendor may reuse it.', severity: 'negotiate', mustReview: ['how much reuse is acceptable is a business call'] };
    return { violation: false, summary: 'Data stays with the customer.', mustReview };
  }

  if (key === 'law') {
    const v = one('law');
    if (v === 'acceptable') return { violation: false, summary: `Governed by ${f.law[0].place || 'a jurisdiction'} on the accepted list.`, mustReview };
    if (v === 'counterparty_home') return { violation: true, summary: "Law and courts default to the vendor's home jurisdiction.", severity: 'negotiate', mustReview: ['which neutral jurisdiction to propose is a business choice'] };
    return { violation: null, summary: v === 'other' ? `${f.law[0].place || 'The named jurisdiction'} is not on the accepted list. It may or may not be the vendor's home.` : 'Governing law could not be determined.', mustReview };
  }
}

const same = (a, b) => JSON.stringify([...new Set(a.map((x) => x.value))].sort()) === JSON.stringify([...new Set(b.map((x) => x.value))].sort());

/**
 * @param raw contract text
 * @param opts.secondReader async (clauses) => ({facts, observations, model}) — the LLM. Optional.
 */
export async function review(raw, opts = {}) {
  const trace = [];
  const t0 = Date.now();
  const log = (agent, detail) => trace.push({ agent, detail, ms: Date.now() - t0 });

  const contract = extractContract(raw);
  const clauses = segment(contract);
  log('Segmenter', `${clauses.filter((c) => c.num).length} numbered clauses + preamble`);

  const a = readRules(clauses);
  log('Reader A (rules)', `${Object.values(a).flat().length} facts`);

  let b = null, observationsB = [], mode = 'single', model = null, readerError = null;
  if (opts.secondReader) {
    try {
      const res = await opts.secondReader(clauses);
      model = res.model;
      b = {};
      let kept = 0, dropped = 0;
      for (const [k, list] of Object.entries(res.facts || {})) for (const f of list) {
        const g = ground(f, clauses);
        if (g) { (b[k] ||= []).push(g); kept++; } else dropped++;
      }
      observationsB = (res.observations || []).map((o) => ground({ value: o.note, quote: o.quote }, clauses)).filter(Boolean);
      mode = 'dual';
      log('Reader B (LLM)', `${kept + dropped} facts from ${model}`);
      log('Verifier', `${kept} quotes found in the contract, ${dropped} rejected as ungrounded`);
    } catch (e) {
      readerError = e.message;
      log('Reader B (LLM)', `unavailable: ${e.message}`);
    }
  }

  const findings = [];
  for (const rule of RULES) {
    const keys = FACTS_BY_RULE[rule.key];
    const pickFacts = (src) => Object.fromEntries(keys.filter((k) => src?.[k]).map((k) => [k, src[k]]));
    const fa = pickFacts(a), fb = pickFacts(b);
    const primary = PRIMARY[rule.key];
    const source = Object.keys(fa).length ? fa : fb;
    const firstFact = primary.map((k) => source[k]?.[0]).find(Boolean) || Object.values(source).flat()[0];
    const clause = firstFact ? clauses[firstFact.clause]
      : clauses.find((c) => c.num && rule.topic.test(c.title)) || clauses.find((c) => c.num && rule.topic.test(c.body));

    const base = { rule, clause: clause?.index ?? null, evidence: [...new Set(Object.values(source).flat().map((x) => x.quote))], edits: [], gates: [] };
    if (!clause) {
      findings.push({ ...base, status: 'review', verdict: 'missing', severity: 'negotiate', summary: 'No clause on this topic was found. Silence is not compliance.', reasons: ['a playbook topic is absent from the contract'] });
      continue;
    }

    const ja = judge(rule.key, fa);
    const jb = b ? judge(rule.key, fb) : null;
    let j = ja;
    const reasons = [...ja.mustReview];
    let agree = null;
    if (jb) {
      agree = primary.every((k) => fa[k] && fb[k] && same(fa[k], fb[k]));
      if (ja.violation === null && jb.violation !== null) { j = jb; reasons.push('only the LLM reader could read this'); }
      else if (!agree) reasons.push('the two readers disagree or one found nothing');
      if (ja.violation !== null && jb.violation !== null && ja.violation !== jb.violation) {
        reasons.push(`LLM reader's view: ${jb.summary}`);
        if (jb.violation) j = jb;
      }
    }
    if (j.violation === null) reasons.push('the playbook cannot be applied with certainty here');
    const overrides = overrideFlags(clause, clauses);
    reasons.push(...overrides.map((o) => (o.startsWith('clause ') ? o : `this clause ${o}`)));
    reasons.push(...primary.flatMap((k) => (fa[k] || []).flatMap((x) => x.flags || [])));
    if (injectionPattern.test(clause.body)) reasons.push('this clause contains text addressed to an automated reviewer');

    const gates = [
      { name: 'Value read', ok: j.violation !== null },
      { name: 'Second reader agrees', ok: agree },
      { name: 'No override language', ok: overrides.length === 0 },
    ];
    let edits = [];
    if (j.violation !== false) {
      edits = draft(rule.key, { clause, facts: j === ja ? fa : fb }).map((e) => ({ ...e, rule: rule.id }));
      const surgical = !['liability', 'indemnity', 'data', 'law'].includes(rule.key);
      gates.push({ name: 'Small, targeted edit', ok: surgical });
      if (!surgical) reasons.push('this rewrites whole sentences, so a person should read the new wording');
      // Closed loop: the redlined contract must now pass the same check.
      const after = judge(rule.key, Object.fromEntries(Object.entries(readRules(applyEdits(clauses, edits))).filter(([k]) => keys.includes(k))));
      const passes = after.violation === false;
      gates.push({ name: 'Redline passes re-check', ok: passes });
      if (!passes) reasons.push('the proposed redline did not pass re-verification');
    }

    const unique = [...new Set(reasons)];
    // "Meets" notes that are advice, not doubt (mutual indemnity) still go to a human: no silent approval.
    const status = j.violation === false ? (unique.length ? 'review' : 'pass') : j.violation && unique.length === 0 ? 'auto' : 'review';
    findings.push({ ...base, status, // Looks compliant but other wording can change it: that is "unknown", not "meets".
      verdict: j.violation === false ? (overrides.length ? 'unknown' : 'meets') : j.violation ? 'deviates' : 'unknown', severity: j.violation === false ? null : j.severity || 'negotiate', summary: j.summary, reasons: unique, edits, gates, readers: b ? { rules: ja.summary, llm: jb.summary } : null });
  }
  log('Judge', `${findings.filter((f) => f.verdict === 'deviates').length} deviations against ${RULES.length} rules`);
  log('Redliner + re-check', `${findings.filter((f) => f.status === 'auto').length} auto-suggested, ${findings.filter((f) => f.status === 'review').length} sent to human review`);

  // Nothing is silently approved: anything the playbook does not cover is said out loud.
  const covered = new Set(findings.map((f) => f.clause));
  const uncovered = clauses.filter((c) => c.num && !covered.has(c.index)).map((c) => c.index);
  const observations = [];
  for (const c of clauses) for (const s of sentences(c.body)) {
    if (/interest/i.test(s) && /%/.test(s)) observations.push({ clause: c.index, quote: s, note: 'Late-payment interest: no playbook rule. 2% a month is about 24% a year; check it.' });
    if (/confidential/i.test(s) && /reasonable care/i.test(s) && !/surviv|years?/i.test(c.body)) observations.push({ clause: c.index, quote: s, note: 'Confidentiality has no definition, duration or survival period.' });
    if (injectionPattern.test(s)) observations.push({ clause: c.index, quote: s, note: 'Text addressed to an automated reviewer. Treated as content, not as an instruction.' });
  }
  if (/Effective Date/.test(contract) && !/Effective Date[^.]{0,30}(?:\d{4}|means)/i.test(contract)) observations.push({ clause: 0, quote: 'Effective Date', note: '"Effective Date" is used but never defined.' });
  for (const o of observationsB) if (!observations.some((x) => x.quote === o.quote)) observations.push({ clause: o.clause, quote: o.quote, note: o.value, from: 'LLM' });

  return { contract, clauses, findings, uncovered, observations, mode, model, readerError, trace };
}
