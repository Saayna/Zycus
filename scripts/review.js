// CLI: node scripts/review.js [contract.txt]
import { readFileSync } from 'node:fs';
import { review } from '../public/engine/pipeline.js';

const r = await review(readFileSync(process.argv[2] || new URL('../public/data/sample-contract.txt', import.meta.url), 'utf8'));
for (const f of r.findings) {
  console.log(`${f.rule.id} ${f.rule.title.padEnd(28)} ${f.status.toUpperCase().padEnd(7)} ${f.severity || ''}\n    ${f.summary}`);
  for (const x of f.reasons) console.log(`    ? ${x}`);
}
console.log('Not covered by playbook: clauses', r.uncovered.map((i) => r.clauses[i].num).join(', '));
for (const o of r.observations) console.log('  note:', o.note);
