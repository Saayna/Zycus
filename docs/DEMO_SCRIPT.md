# 5-minute demo script

**0:00 Problem.** "The other side sends their contract. The danger is not a tool that misses something obvious, it is one that sounds sure when it is wrong."

**0:30 Sample.** Open the app. "Three fixes are auto-suggested, four need me." Open Termination: point at the gates.

**1:30 Human review.** Open Liability. Explain the ceiling-versus-minimum contradiction and the uncapped customer liability. Click **Accept redline** and show the document change.

**2:30 Break it.** Click **Hidden override**, then **Fake "mutual"**, then **Prompt injection**. Then let the interviewer edit the text.

**3:30 Export.** Download the Word redline, open it in Word, show tracked changes and comments.

**4:15 What broke.** The self-rejected redline (BUILDLOG item 1).

**4:45 Limits.** One sample, English patterns, templates need legal sign-off.

## Likely questions
- **Why not just ask one LLM?** It can't show why it is sure. Here the judgment is code, the evidence is quoted, and disagreement is visible.
- **Is this really multi-agent?** Two independent readers, a verifier, a judge using the playbook as a tool, a redliner and a re-checker. Only one of them is an LLM, on purpose.
- **What if the LLM hallucinates?** A quote that isn't in the contract is dropped, and it can't decide compliance.
- **What if the LLM is down?** Rules-only mode, clearly labelled.
- **Why does so much go to review?** A wrong auto-edit costs more than a click.
- **How would you measure it?** Precision of auto-suggestions first (target near 100%), then recall of deviations, then share needing review, on 20+ lawyer-labelled contracts.
- **What did the AI get wrong?** The four items in BUILDLOG.
- **What would you build next?** Editable playbook, PDF input, learning from rejected redlines.

## Before the interview
- Open the live link 10 minutes early and check the header says the LLM is connected.
- Run the sample with the second reader on and check the results. Free-tier credits and rate limits are limited.
- Read `pipeline.js` until you can explain `judge` and the gates in your own words.
