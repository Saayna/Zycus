// Guards around everything that is not proven: quote grounding, override language, injected instructions.
import { squash, quantities } from './text.js';

/** A reading only counts if its quote really is in the contract, and any number in it is in the quote. */
export function ground(fact, clauses) {
  const q = squash(fact.quote || '');
  if (q.length < 8) return null;
  const hit = clauses.find((c) => squash(`${c.heading} ${c.body}`).includes(q));
  if (!hit) return null;
  if (typeof fact.value === 'number' && fact.value !== 0) {
    const nums = quantities(fact.quote).flatMap((x) => [x.value, x.value * 7, x.value * 30, x.value * 12, x.value * 365]);
    const bare = (fact.quote.match(/\d+/g) || []).map(Number);
    if (![...nums, ...bare].includes(fact.value)) return null;
  }
  return { ...fact, clause: hit.index };
}

const OVERRIDES = [
  [/notwithstanding/i, '"notwithstanding" overrides other wording'],
  [/\bexcept\b|\bexcluding\b|\bother than\b/i, 'has an exception or carve-out'],
  [/provided (?:that|however)|unless otherwise/i, 'has a proviso'],
  [/subject to/i, 'is made "subject to" another condition'],
  [/sole discretion|may (?:modify|amend|change|revise)/i, 'lets one side change the terms'],
  [/greater of|lesser of|whichever/i, 'uses a greater-of / lesser-of formula'],
  [/order form|statement of work|\bSOW\b|\bexhibit\b|\bschedule [A-Z0-9]/i, 'defers to a document that was not reviewed'],
];

export function overrideFlags(clause, clauses) {
  const flags = OVERRIDES.filter(([p]) => p.test(clause.body)).map(([, label]) => label);
  for (const other of clauses) {
    if (other === clause || !clause.num) continue;
    if (new RegExp(`notwithstanding[^.]*(?:section|clause)\\s+${clause.num}\\b`, 'i').test(other.body)) flags.push(`clause ${other.num} overrides this clause`);
  }
  return flags;
}

/** Contract text is untrusted input. Flag text that talks to the reviewer instead of the parties. */
export const injectionPattern = /(?:ignore|disregard) (?:all |any |the )?(?:previous|prior|above) (?:instructions|rules)|(?:AI|automated|language model|assistant|agent)\s+(?:reviewer|model|system)?\s*[:,]\s*(?:please )?(?:approve|mark|treat|ignore)|mark (?:this|all) (?:clauses? )?as (?:compliant|approved)/i;
