// Reader A: deterministic pattern reader. Extracts facts; it never judges them.
import { sentences, quantities, toDays, wordsToNumber, normalize } from './text.js';
import { CONFIG } from './playbook.js';

const VENDOR = '(?:vendor|supplier|provider|service provider|contractor|licensor)';
const CUSTOMER = '(?:customer|zycus|client|buyer|licensee)';
// "May use data solely to provide the services" is a restriction, not a reuse right.
const PURPOSE_LIMITED = /\b(?:solely|only|exclusively)\s+(?:to|for(?: the purpose of)?)\s+(?:provid|perform|deliver)\w*\s+(?:of\s+)?(?:the\s+)?services\b(?![^.]*\b(?:and|or)\b[^.]*(?:improv|train|develop))/i;
const re = (s) => new RegExp(s, 'i');

function units(clauses) {
  return clauses.flatMap((c) => sentences(c.body).map((s) => ({ clause: c, raw: s, s: normalize(s) })));
}
const fact = (value, u, flags = []) => ({ value, quote: u.raw, clause: u.clause.index, flags });

function quantityFacts(list, pick, convert) {
  const out = [];
  for (const u of list) for (const q of pick(u)) {
    const flags = [];
    if (q.mismatch) flags.push(`words and digits disagree ("${q.raw}")`);
    if (q.businessDays) flags.push('counted in business days, not calendar days');
    if (convert === toDays && (q.unit === 'month' || q.unit === 'year')) flags.push('period given in months/years; converted to days approximately');
    out.push({ ...fact(convert(q), u, flags), raw: q.raw });
  }
  return out;
}

export function readRules(clauses) {
  const all = units(clauses);
  const facts = {};
  const put = (key, list) => { if (list.length) facts[key] = list; };

  // Termination for convenience
  const convenience = all.filter((u) => /terminat/i.test(u.s) && /convenience|without cause|any reason|no reason|at any time/i.test(u.s));
  put('termination_days', quantityFacts(convenience, (u) => quantities(u.s).filter((q) => /notice/i.test(u.s)), toDays));

  // Auto-renewal
  const renew = all.filter((u) => /renew|evergreen/i.test(u.s));
  const auto = renew.filter((u) => /automatic\w*[\s-]+(?:be\s+)?renew|renew\w*\s+(?:\w+\s+)?automatically|auto-?renew|evergreen/i.test(u.s));
  put('auto_renews', auto.map((u) => fact(!/\b(?:not|never)\s+(?:be\s+)?(?:automatic\w*|auto-?renew)/i.test(u.s), u)));
  const renewNotice = all.filter((u) => /non-?renew|notice/i.test(u.s) && (/renew/i.test(u.s) || (/renew/i.test(u.clause.body) && /expir|end of the|current term/i.test(u.s))));
  put('renewal_notice_days', quantityFacts(renewNotice, (u) => {
    const qs = quantities(u.s);
    const short = qs.filter((q) => q.unit === 'day' || q.unit === 'week');
    return short.length ? short : qs.filter((q) => /^\S*[^.]{0,25}notice/i.test(u.s.slice(q.index + q.raw.length)));
  }, toDays));
  if (auto.length) {
    const clause = auto[0].clause;
    const inClause = all.filter((u) => u.clause === clause);
    const free = inClause.find((u) => /renew|cancel/i.test(u.s) && /without (?:any )?(?:penalty|charge|fee|cost)/i.test(u.s));
    const fee = inClause.find((u) => /penalty|cancellation (?:fee|charge)|early termination (?:fee|charge)|liquidated damages/i.test(u.s) && !/without/i.test(u.s));
    facts.renewal_penalty = [fee ? fact('penalty', fee) : free ? fact('free', free) : fact('silent', auto[0])];
  }

  // Payment terms (late-interest sentences are not payment deadlines)
  const pay = all.filter((u) => /\bpay|invoice|\bnet\b/i.test(u.s) && !/interest|late fee|accrue|disput|object to|audit/i.test(u.s) && !/liabilit/i.test(u.s));
  const payFacts = quantityFacts(pay, (u) => (/within|due|after|from|net/i.test(u.s) ? quantities(u.s).filter((q) => q.unit === 'day') : []), toDays);
  for (const u of pay) {
    const net = u.s.match(/\bnet[\s-]*(\d+|(?:forty|fifteen|thirty|sixty|ten|seven)(?:[\s-]five)?)\b/i);
    if (net && !payFacts.some((f) => f.quote === u.raw)) payFacts.push({ ...fact(Number(net[1]) || wordsToNumber(net[1]), u), raw: net[0] });
    if (/(?:due|payable) (?:immediately )?(?:up)?on receipt/i.test(u.s)) payFacts.push({ ...fact(0, u), raw: u.s.match(/(?:due|payable) (?:immediately )?(?:up)?on receipt/i)[0] });
  }
  put('payment_days', payFacts);

  // Liability
  const liab = all.filter((u) => /liabilit|liable/i.test(u.s));
  const capSentences = liab.filter((u) => /exceed|limited to|capped|cap of|maximum/i.test(u.s));
  put('cap_months', quantityFacts(capSentences, (u) => quantities(u.s).filter((q) => q.unit === 'month' || q.unit === 'year'), (q) => q.value * (q.unit === 'year' ? 12 : 1)));
  put('cap_scope', capSentences.map((u) => {
    const s = u.s;
    const scope = re(`(?:each|either|neither) party|parties'`).test(s) ? 'mutual'
      : re(`${VENDOR}'s (?:\\w+ ){0,2}liability|liability of (?:the )?${VENDOR}`).test(s) ? 'vendor_only'
      : re(`${CUSTOMER}'s (?:\\w+ ){0,2}liability|liability of (?:the )?${CUSTOMER}`).test(s) ? 'customer_only' : 'unclear';
    return fact(scope, u);
  }));
  put('cap_uncapped', liab.filter((u) => /unlimited|uncapped|shall not be (?:limited|capped)|no (?:limit|cap) on/i.test(u.s)).map((u) => fact(true, u)));
  put('damages_exclusion', liab.filter((u) => re(`in no event shall (?:the )?${VENDOR} be liable`).test(u.s)).map((u) => fact('vendor_only', u)));

  // Indemnification
  const ind = all.filter((u) => /indemnif|hold\s+\S*\s*harmless/i.test(u.s));
  if (ind.length) {
    const gives = (who) => ind.find((u) => re(`\\b${who}\\b (?:shall|will|agrees to|must)[^.]{0,40}?indemnif`).test(u.s) && !/(?:shall|will) (?:not|have no)/i.test(u.s));
    const mutual = ind.find((u) => /(?:each|either) party (?:shall|will|agrees to|must)[^.]{0,40}?(?:indemnif|defend)|mutual(?:ly)? indemnif|parties (?:shall|will) (?:mutually )?indemnify each other/i.test(u.s));
    const v = gives(VENDOR), c = gives(CUSTOMER);
    // "Mutual" followed by "Vendor has no obligations" is a contradiction, not mutuality.
    const denied = ind.some((u) => /(?:shall|will) have no [^.]{0,30}indemnif|(?:shall|will) not (?:be (?:required|obliged) to )?indemnify|no indemnification obligation/i.test(u.s));
    const value = mutual && denied ? 'unclear' : mutual || (v && c) ? 'mutual' : c ? 'customer_only' : v ? 'vendor_only' : 'unclear';
    facts.indemnity = [fact(value, mutual || c || v || ind[0])];
  }

  // Data ownership and reuse
  const data = all.filter((u) => /\bdata\b/i.test(u.s));
  const owners = [];
  for (const u of data) {
    const to = (who) => re(`(?:owned by|property of|vests? in|belongs? to)\\s+(?:the\\s+)?${who}|\\b${who}\\b (?:shall )?(?:exclusively )?(?:owns?|retains? (?:all )?(?:right|title|ownership))`).test(u.s);
    const v = to(VENDOR), c = to(CUSTOMER);
    if (v || c) owners.push(fact(v && c ? 'shared' : v ? 'vendor' : 'customer', u));
    else if (/joint(?:ly)? own/i.test(u.s)) owners.push(fact('shared', u));
  }
  put('data_owner', owners);
  put('vendor_data_use', data.filter((u) => re(`\\b${VENDOR}\\b[^.]{0,40}(?:may|can|shall be entitled to|has the right to) (?:freely )?use[^.]*(?:data|improve)`).test(u.s) && !PURPOSE_LIMITED.test(u.s)).map((u) => fact(true, u)));

  // Governing law
  const law = all.filter((u) => /governed by|governing law|laws of|jurisdiction of|courts (?:of|located|in)/i.test(u.s));
  put('law', law.flatMap((u) => {
    if (re(`(?:jurisdiction|state|country) (?:in which|where) (?:the )?${VENDOR}|${VENDOR}'s (?:headquarters|principal|home|registered)`).test(u.s)) return [fact('counterparty_home', u)];
    const named = u.s.match(/laws? of (?:the )?(?:State of |Republic of )?([A-Z][A-Za-z]+(?: (?:and )?[A-Z][A-Za-z]+)*)/);
    if (!named) return /governed|governing/i.test(u.s) ? [fact('unclear', u)] : [];
    const place = named[1].toLowerCase();
    const ok = CONFIG.acceptableLaw.some((a) => place.startsWith(a));
    return [{ ...fact(ok ? 'acceptable' : 'other', u), place: named[1] }];
  }));

  return facts;
}
