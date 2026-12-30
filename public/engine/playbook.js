// The playbook is data, not prompt text. Change a threshold here and the checks,
// redlines and re-verification all follow. The LLM reader never sees these numbers.
export const CONFIG = {
  minTerminationDays: 30,
  minRenewalNoticeDays: 30,
  minPaymentDays: 30,
  capMonths: 12,
  // Jurisdictions treated as neutral / Zycus-favorable. A business assumption: confirm with Legal.
  acceptableLaw: ['delaware', 'new york', 'england and wales', 'singapore'],
  preferredLaw: 'the State of Delaware, USA',
};

export const RULES = [
  { id: 'R1', key: 'liability', title: 'Liability cap', text: 'Liability cap must not exceed 12 months of fees paid under the agreement.', why: 'Uncapped or excessive exposure is a standard deal-breaker.', topic: /liabilit/i },
  { id: 'R2', key: 'termination', title: 'Termination for convenience', text: "Termination for convenience requires at least 30 days' written notice.", why: 'Shorter notice leaves no time to move critical procurement workflows.', topic: /terminat/i },
  { id: 'R3', key: 'renewal', title: 'Auto-renewal', text: 'Auto-renewal needs at least 30 days’ notice before renewal and must be cancellable without penalty.', why: 'Silent renewals with penalties trap the company.', topic: /renew|evergreen/i },
  { id: 'R4', key: 'data', title: 'Data ownership', text: 'All data processed under the agreement remains the property of Zycus (or its customer).', why: 'Ambiguous ownership creates compliance and IP risk.', topic: /\bdata\b/i },
  { id: 'R5', key: 'indemnity', title: 'Indemnification', text: 'Indemnification must be mutual, not one-sided.', why: 'One-sided indemnity shifts risk onto Zycus.', topic: /indemnif|hold\s+\S*\s*harmless/i },
  { id: 'R6', key: 'payment', title: 'Payment terms', text: 'Payment terms should be Net 30 or longer; anything shorter needs escalation.', why: 'Short cycles strain working capital.', topic: /\bpay(?:s|able|ment|ments)?\b|invoice/i },
  { id: 'R7', key: 'law', title: 'Governing law', text: 'Governing law should be neutral or Zycus-favorable, not automatically the counterparty’s home.', why: 'Unfavorable jurisdiction raises dispute cost and risk.', topic: /governing law|governed by|jurisdiction of|courts?\b/i },
];
