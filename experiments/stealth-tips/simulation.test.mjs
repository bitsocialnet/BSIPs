import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { announce, canRecover, commitment, paymentOpening, recipient, v1Suffix, verifiesReceiver } from './stealth.mjs';

const parent = 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG';
const other = 'another synthetic parent';
const hex = s => Buffer.from(s, 'hex');

test('BSIP-24 parent binding matches the specification byte for byte', () => {
  assert.equal(v1Suffix(parent),
    '0xa1616da16762736f2d74697058209e70d347eb27e5edfa2b03409b020ecdaba0997a7a4806a5c441694ea6bf9b5d002e0280218021802180218021802180218021');
});

test('draft ERC-8441 V3-06, V3-08 and V3-16 agree on destination and view tag', () => {
  const v = JSON.parse(readFileSync(new URL('./erc-8441.json', import.meta.url), 'utf8'));
  const meta = { scheme: 3, view: hex(v.view), spend: hex(v.spend), ek: hex(v.ek) };
  const a = announce(meta, { esk: hex(v.esk), m: hex(v.m) });
  assert.equal(a.to, '0x' + v.address);
  assert.equal(a.tag, Number.parseInt(v.tag, 16));
  assert.equal(a.ephemeralPubKey.length, 1121);
});

for (const scheme of [1, 3]) {
  test('scheme ' + scheme + ' — recipient recovery and node verification', t => {
    const author = recipient(scheme);
    const stranger = recipient(scheme);
    const destinations = new Set();
    for (let i = 0; i < 100; i++) {
      const opening = paymentOpening(scheme);
      const a = announce(author.meta, opening);
      assert.ok(verifiesReceiver(author.meta, opening, a, a.to));
      assert.ok(canRecover(author, a));
      assert.ok(!canRecover(stranger, a));
      assert.ok(!verifiesReceiver(stranger.meta, opening, a, a.to));
      assert.ok(!verifiesReceiver(author.meta, paymentOpening(scheme), a, a.to));
      assert.ok(!verifiesReceiver(author.meta, opening, a, '0x' + '00'.repeat(20)));
      destinations.add(a.to);
    }
    assert.equal(destinations.size, 100);
    t.diagnostic('100 fresh destinations, 100 verified and recovered, 0 accepted mismatches');
  });

  test('scheme ' + scheme + ' — a correct payment with an unusable announcement fails', () => {
    const author = recipient(scheme);
    const opening = paymentOpening(scheme);
    const a = announce(author.meta, opening);
    const badKey = Buffer.from(a.ephemeralPubKey);
    badKey[badKey.length - 1] ^= 1;
    for (const altered of [
      { ...a, tag: a.tag ^ 1 },
      { ...a, scheme: 99 },
      { ...a, ephemeralPubKey: badKey },
      { ...a, ephemeralPubKey: badKey.subarray(1) },
    ]) {
      assert.ok(!verifiesReceiver(author.meta, opening, altered, a.to));
      assert.ok(!canRecover(author, altered));
    }
    if (scheme === 3) {
      assert.ok(!verifiesReceiver(author.meta, { esk: opening.esk }, a, a.to));
      assert.ok(!verifiesReceiver(author.meta, { ...opening, m: randomBytes(32) }, a, a.to));
    }
  });
}

test('public observer — direct CID matching and residual sender correlation', t => {
  const { meta } = recipient(1);
  const v1 = [];
  const blinded = [];
  const targetDestinations = new Set();
  for (let i = 0; i < 100; i++) {
    const cid = i % 2 ? other : parent;
    const { to } = announce(meta, paymentOpening(1));
    if (cid === parent) targetDestinations.add(to);
    // Two alternative public datasets. Neither includes a CID, opening or tip record.
    // First two payments share a minute to show when correlation is ambiguous.
    const tx = { to, sender: 'Alice', amount: 5, minute: i < 2 ? 0 : i };
    v1.push({ ...tx, binding: v1Suffix(cid) });
    blinded.push({ ...tx, binding: commitment(cid, 'tip', randomBytes(32)) });
  }
  const matched = v1.filter(row => row.binding === v1Suffix(parent));
  assert.equal(targetDestinations.size, 50);
  assert.deepEqual(new Set(matched.map(row => row.to)), targetDestinations);
  assert.equal(new Set(blinded.map(row => row.binding)).size, 100);
  const candidates = minute => blinded.filter(row =>
    row.sender === 'Alice' && row.amount === 5 && row.minute === minute);
  assert.equal(candidates(42).length, 1);
  assert.ok(targetDestinations.has(candidates(42)[0].to));
  assert.equal(candidates(0).length, 2);
  assert.equal(candidates(0).filter(row => targetDestinations.has(row.to)).length, 1);
  t.diagnostic('CID matched 50/50 v1 tips and 0/50 controls. 100 distinct commitments. Metadata left 1 or 2 candidates by construction.');
});

// Trusted synthetic chain inputs. This models only the node's local checks for
// one tip plus one fee, not the rest of BSIP-24 or independent public verification.
function nodeAccepts(used, meta, cid, tip, fee, claim) {
  const ids = [tip, fee].map(tx => tx.chainId + ':' + tx.hash.toLowerCase());
  if (tip.chainId !== fee.chainId || ids[0] === ids[1] || ids.some(id => used.has(id))) return false;
  if (![claim.tipSalt, claim.feeSalt].every(s => s instanceof Uint8Array && s.length === 32)) return false;
  if (tip.binding !== commitment(cid, 'tip', claim.tipSalt) ||
      fee.binding !== commitment(cid, 'fee', claim.feeSalt) ||
      !verifiesReceiver(meta, claim.opening, tip.announcement, tip.to)) return false;
  for (const id of ids) used.add(id);
  return true;
}

test('private openings bind the tip and fee; the same node refuses reuse of either transaction', () => {
  const { meta } = recipient(1);
  const used = new Set();
  const makeClaim = () => {
    const claim = { opening: paymentOpening(1), tipSalt: randomBytes(32), feeSalt: randomBytes(32) };
    const announcement = announce(meta, claim.opening);
    const tx = (role, salt) => ({
      chainId: 1, hash: '0x' + randomBytes(32).toString('hex'), binding: commitment(parent, role, salt),
    });
    return { claim, tip: { ...tx('tip', claim.tipSalt), to: announcement.to, announcement }, fee: tx('fee', claim.feeSalt) };
  };
  const { tip, fee, claim } = makeClaim();
  assert.ok(!nodeAccepts(used, meta, other, tip, fee, claim));
  assert.ok(!nodeAccepts(used, meta, parent, tip, fee, { ...claim, tipSalt: undefined }));
  assert.ok(!nodeAccepts(used, meta, parent, tip, { ...fee, hash: tip.hash }, claim));
  assert.ok(!nodeAccepts(used, meta, parent, tip, fee, { ...claim, tipSalt: randomBytes(32) }));
  assert.ok(!nodeAccepts(used, meta, parent, tip, fee, { ...claim, feeSalt: randomBytes(32) }));
  assert.notEqual(commitment(parent, 'fee', claim.tipSalt), tip.binding);
  assert.equal(used.size, 0);
  assert.ok(nodeAccepts(used, meta, parent, tip, fee, claim));
  const next = makeClaim();
  assert.ok(!nodeAccepts(used, meta, parent, tip, next.fee, { ...claim, feeSalt: next.claim.feeSalt }));
  assert.ok(!nodeAccepts(used, meta, parent, next.tip, fee, { ...next.claim, feeSalt: claim.feeSalt }));
  assert.ok(nodeAccepts(used, meta, parent, next.tip, next.fee, next.claim));
});
