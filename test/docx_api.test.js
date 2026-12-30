import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { review } from '../public/engine/pipeline.js';
import { applyEdits } from '../public/engine/redline.js';
import { redlineDocx, docxText } from '../public/engine/docx.js';
import { readWithLLM, shape } from '../api/read.js';

const sample = readFileSync(new URL('../public/data/sample-contract.txt', import.meta.url), 'utf8');

test('Word export round-trips and carries tracked changes', async () => {
  const r = await review(sample);
  const revised = applyEdits(r.clauses, r.findings.flatMap((f) => f.edits));
  const bytes = redlineDocx(r.clauses, revised, { 1: ['check <this> & that'] });
  const xml = new TextDecoder().decode(bytes);
  assert.ok(xml.includes('<w:ins ') && xml.includes('<w:del ') && xml.includes('w:delText'));
  const accepted = await docxText(bytes); // w:t only, so this is the "accept all" text
  assert.ok(accepted.includes('within 30 days of receipt'));
  assert.ok(!accepted.includes('within 15 days of receipt'));
});

test('second reader request and response handling (mocked, no network)', async () => {
  let sent;
  const fake = async (url, init) => {
    sent = { url, auth: init.headers.authorization, body: JSON.parse(init.body) };
    return { ok: true, json: async () => ({ choices: [{ message: { content: '```json\n{"facts":{"payment_days":[{"value":"15","quote":"within 15 days of receipt"}]}}\n```' } }] }) };
  };
  const out = await readWithLLM('contract', 'k', fake);
  assert.equal(out.facts.payment_days[0].value, 15);
  assert.ok(sent.url.endsWith('/chat/completions'));
  assert.equal(sent.auth, 'Bearer k');
  assert.ok(!/at least 30|must not exceed/i.test(sent.body.messages[0].content), 'reader must not see thresholds');
});

test('falls back to the next model, then surfaces the error', async () => {
  let calls = 0;
  await assert.rejects(readWithLLM('c', 'k', async () => { calls++; return { ok: false, status: 429 }; }), /429/);
  assert.ok(calls >= 2);
});

test('malformed model output is dropped, not trusted', () => {
  assert.deepEqual(shape({ facts: { payment_days: [{ value: 'soon', quote: 'x' }, { value: 5 }] } }).facts.payment_days, []);
});
