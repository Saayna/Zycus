# Build log: what broke and how it was found

Built with Claude as the coding agent. These failures happened during the build.

## 1. The agent rejected its own redline (main story)
- **Symptom:** on the first run, Data ownership said "the proposed redline did not pass re-verification".
- **Diagnosis:** the replacement said "Vendor may use such data solely to provide the services". The reuse pattern matched "Vendor may use ... data" and ignored "solely".
- **Fix:** `PURPOSE_LIMITED` in `readerRules.js`. It still counts as reuse if improvement or training is added.
- **Proof / reproduce:** delete `&& !PURPOSE_LIMITED.test(u.s)`, run `npm test`: 2 of 23 fail. Restore: 23 pass.

## 2. Fake "mutual" indemnity read as compliant
"Each party shall indemnify the other. Vendor shall have no indemnification obligations." was judged *meets*. Now a contradiction makes the direction `unclear`.

## 3. Dispute window read as payment term
"Customer may dispute an invoice within 45 days" was collected as a second payment deadline. Dispute, objection and audit sentences are now excluded.

## 4. Greater-of cap shown as "meets"
It was sent to review but still labelled as meeting the playbook. Override language now turns *meets* into *unknown*.

Items 2 to 4 were found by deliberately writing hostile wording, not by the sample contract. Each has a test.
