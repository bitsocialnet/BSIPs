// Separate process. Only receives the public fixture, the reader's own checkpoint
// and verifying key, and compact receipts. No openings, selections or witness files.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { replayWindow } from '../local-chain.mjs';
import { candidates, statement } from './statement.mjs';
import { reader } from './backend.mjs';

const { context, raw, checkpoint, receipts } = deserialize(readFileSync(0));
const start = performance.now();
const window = await replayWindow(context.sender, raw, checkpoint);
const { inputs } = statement(window, context);
const replayMs = Math.round(performance.now() - start);
const check = reader(process.cwd());
const [first, reusedFee, reusedTip, second] = receipts;

// A false claim must never reserve valid nullifiers.
const wrong = { ...context, parent: context.parent.slice(0, -1) + 'H' };
assert.equal(check(statement(window, wrong).inputs, first), 'invalid proof');
const altered = Buffer.from(first);
altered[0] ^= 1;
assert.equal(check(inputs, altered), 'invalid proof');
assert.equal(check(inputs, first.subarray(1)), 'invalid length');
const before = performance.now();
assert.equal(check(inputs, first), 'accepted');
const verifyMs = Math.round(performance.now() - before);
assert.equal(check(inputs, first), 'reused payment');
if (reusedFee) {
  // A fresh reader has no evidence of reuse until it sees both receipts.
  // Rejection must leave the other, unused payment free.
  assert.ok(!first.subarray(0, 32).equals(reusedFee.subarray(0, 32)));
  assert.ok(first.subarray(32, 64).equals(reusedFee.subarray(32, 64)));
  assert.equal(reader(process.cwd())(inputs, reusedFee), 'accepted');
  assert.equal(check(inputs, reusedFee), 'reused payment');
  assert.ok(first.subarray(0, 32).equals(reusedTip.subarray(0, 32)));
  assert.ok(!first.subarray(32, 64).equals(reusedTip.subarray(32, 64)));
  assert.equal(reader(process.cwd())(inputs, reusedTip), 'accepted');
  assert.equal(check(inputs, reusedTip), 'reused payment');
  const splice = Buffer.concat([second.subarray(0, 64), first.subarray(64)]);
  assert.equal(check(inputs, splice), 'invalid proof');
  assert.equal(check(inputs, second), 'accepted');
  await assert.rejects(replayWindow(context.sender, raw.slice(0, -1), checkpoint), /untrusted chain window/);
  for (const key of ['tip_root', 'fee_root']) {
    const changed = Buffer.from(inputs[key]);
    changed[1] ^= 1;
    assert.equal(reader(process.cwd())({ ...inputs, [key]: changed }, first), 'invalid proof');
  }
  const otherRecipient = { ...context, meta: { ...context.meta, spend: context.meta.view } };
  assert.equal(check(statement(window, otherRecipient).inputs, first), 'invalid proof');
  assert.throws(() => statement(window, { ...context, feeAmount: context.feeAmount + 1n }), /candidates/);
  assert.throws(() => statement(window, { ...context, amount: context.amount + 1n }), /candidates/);
} else {
  // Extra timing information can identify a pair even after successful verification.
  // Check every aligned two-block interval, without asking which one was used.
  assert.ok(context.token);
  const noTransfers = window.map(tx => tx.to === context.token ? { ...tx, logs: [] } : tx);
  assert.throws(() => statement(noTransfers, context), /candidates/);
  const setup = window.slice(0, 6); // deployments and announcements
  for (let i = 6; i < window.length; i += 2) {
    const { tips, fees } = candidates([...setup, ...window.slice(i, i + 2)], context);
    assert.equal(tips.length, 1);
    assert.equal(fees.length, 1);
  }
  console.log('timing control: each of four known two-block intervals leaves one tip and one fee');
}
console.log('reader: ' + window.length + ' signed transactions replayed and indexed in ' + replayMs +
  ' ms; verify ' + verifyMs + ' ms; ' + first.length + ' receipt bytes');
