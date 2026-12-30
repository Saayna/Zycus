# SecondRead: a contract redlining agent that knows when to stop

Zycus PM intern take-home, **Track B (Redlining)**.

> The model reads, code decides, a person signs.

SecondRead reviews a counterparty contract against the 7-rule playbook, proposes replacement language as tracked changes, and auto-suggests only what passes every check. Everything else goes to a person **with the reason**.

![Redlines beside reasons](docs/screenshots/2-redlines.png)

**Live demo:** _add your Vercel link here_

## Run it

Node 20+. No dependencies to install.

```bash
npm start          # http://localhost:3000
npm test           # 23 tests
npm run review     # review the sample in the terminal
```

Rules-only mode works with no API key. To switch on the second reader, deploy to Vercel (no key needed). To use it locally, copy `.env.example` to `.env` and add a Vercel AI Gateway key.

## Architecture

```mermaid
flowchart LR
  C[Contract .docx / text] --> S[Segmenter]
  S --> A[Reader A<br>rules]
  S --> B[Reader B<br>LLM]
  B --> V[Verifier<br>quote must exist]
  P[(Playbook tool)] --> J
  A --> J[Judge<br>deterministic]
  V --> J
  J --> R[Redliner]
  R --> K[Re-check<br>redline must pass]
  K --> H[Human accept / reject]
  H --> W[Word tracked changes + decision log]
```

| Component | File | Job |
|---|---|---|
| Orchestrator | `public/engine/pipeline.js` | Runs the steps, applies the gates, records a trace |
| Reader A | `public/engine/readerRules.js` | Pattern extraction of facts and evidence |
| Reader B | `api/read.js` | LLM extraction. Never sees the thresholds, never judges |
| Verifier | `public/engine/verify.js` | Quote grounding, override language, prompt-injection flag |
| Playbook | `public/engine/playbook.js` | Rules and thresholds as data |
| Redliner | `public/engine/redline.js` | Replacement language and word-level diff |
| Word I/O | `public/engine/docx.js` | Reads .docx, writes tracked changes and comments |

## How it decides to act or to flag

No confidence percentage. A fix is **auto-suggested** only when every gate that applies passes:

1. **Value read:** the wording resolves to a number or a party.
2. **Second reader agrees** (when the LLM is on): a quote not found in the contract is discarded.
3. **No override language:** "notwithstanding", carve-outs, greater-of, deferral to an SOW.
4. **Small, targeted edit:** rewriting whole sentences always needs a person.
5. **Re-check:** the redlined contract must pass the same rule.

Severity (**escalate** / **negotiate**) is separate from confidence (**auto** / **review**). Missing topics are flagged, and clauses the playbook does not cover are listed as unchecked, not approved.

In rules-only mode gate 2 cannot run. The screen says so.

## A judgment call worth reading

The playbook says the liability cap "must not exceed 12 months". The sample pack's notes treat a 3-month cap as a violation of a 12-month *minimum*. Both cannot be the literal rule. SecondRead does not pick silently: it asks the reviewer, proposes a mutual 12-month cap, and points out that the draft leaves the customer's liability uncapped.

## Result on the sample contract (rules-only)

| Rule | Outcome |
|---|---|
| Termination, Auto-renewal, Payment | Auto-suggested |
| Liability, Data ownership, Indemnity, Governing law | Human review |
| Clauses 7 and 8 | Listed as not covered |

## Deploy (Vercel, free)

1. Push this folder to GitHub.
2. In Vercel: **Add New Project**, import the repo, keep the defaults.
3. Deploy. No environment variable is needed: the function uses the project's Vercel token. Free AI Gateway credits may require a payment method on the account.
4. Open the link. The header should read **Second reader: LLM connected**.

## Limits

- Rule patterns are English and were written around one sample contract. This is not an accuracy claim.
- The re-check uses Reader A, so it shares that reader's blind spots.
- Replacement clauses are templates and need legal sign-off.
- No PDF or scanned input. Files with Word auto-numbering are read paragraph by paragraph.
- With the LLM on, contract text goes through Vercel AI Gateway to a model provider, who may retain it, so use sample contracts only. There is a toggle to turn it off.
- The public `/api/read` endpoint has a size limit but no rate limit.
- Automated tests mock the LLM. Verify the live call after deploying.

## Built with AI tools

Built with Claude (Anthropic) as the coding agent. See [docs/BUILDLOG.md](docs/BUILDLOG.md) for what it got wrong and how that was caught.

_Decision support only, not legal advice._
