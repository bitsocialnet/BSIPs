import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { announce, canRecover, commitment, destinationFor, hybridFields, paymentOpening, recipient, v1Suffix, verifiesAnnouncement } from './stealth.mjs';

const parent = 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG';
const other = 'another synthetic parent';
const hex = s => Buffer.from(s, 'hex');

test('BSIP-24 parent binding matches the specification byte for byte', () => {
  assert.equal(v1Suffix(parent),
    '0xa1616da16762736f2d74697058209e70d347eb27e5edfa2b03409b020ecdaba0997a7a4806a5c441694ea6bf9b5d002e0280218021802180218021802180218021');
});

test('scheme 1 — fixed compressed-point vector cross-checked with OpenSSL', () => {
  // Toy scalars 1 (spend), 2 (view), 3 (ephemeral) give a shared point of 6G.
  const meta = {
    scheme: 1,
    spend: hex('0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798'),
    view: hex('02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5'),
  };
  const a = announce(meta, { esk: hex('03'.padStart(64, '0')) });
  assert.equal(a.ephemeralPubKey.toString('hex'), '02f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9');
  assert.equal(a.to, '0x7f7d3bae345ae700dcda65d1b1f98f43835a17c4');
  assert.equal(a.tag, 0xcd);
});

test('draft ERC-8441 V3-06, V3-08 and V3-16 agree on destination and view tag', () => {
  const v = JSON.parse(readFileSync(new URL('./erc-8441.json', import.meta.url), 'utf8'));
  const meta = { scheme: 3, view: hex(v.view), spend: hex(v.spend), ek: hex(v.ek) };
  const a = announce(meta, { esk: hex(v.esk), m: hex(v.m) });
  assert.equal(a.to, '0x' + v.address);
  assert.equal(a.tag, Number.parseInt(v.tag, 16));
  assert.equal(a.ephemeralPubKey.length, 1121);
});

test('a disclosed hybrid secret alone checks the address but cannot authenticate the announcement', () => {
  const v = JSON.parse(readFileSync(new URL('./erc-8441.json', import.meta.url), 'utf8'));
  const meta = { scheme: 3, view: hex(v.view), spend: hex(v.spend), ek: hex(v.ek) };
  const opening = { esk: hex(v.esk), m: hex(v.m) };
  const event = announce(meta, opening);
  assert.ok(verifiesAnnouncement(meta, opening, event));
  const fields = hybridFields(hex(v.ss));
  const changed = { ...event, ephemeralPubKey: Buffer.from(event.ephemeralPubKey) };
  changed.ephemeralPubKey[100] ^= 1; // Change only the ML-KEM ciphertext.
  assert.equal(destinationFor(meta.spend, fields.offset), changed.to);
  assert.equal(fields.tag, changed.tag);
  assert.ok(!verifiesAnnouncement(meta, opening, changed));
});

for (const scheme of [1, 3]) {
  test('scheme ' + scheme + ' — recipient recovery and node verification', t => {
    const author = recipient(scheme);
    const stranger = recipient(scheme);
    const destinations = new Set();
    for (let i = 0; i < 100; i++) {
      const opening = paymentOpening(scheme);
      const a = announce(author.meta, opening);
      assert.ok(verifiesAnnouncement(author.meta, opening, a));
      assert.ok(canRecover(author, a));
      assert.ok(!canRecover(stranger, a));
      assert.ok(!verifiesAnnouncement(stranger.meta, opening, a));
      assert.ok(!verifiesAnnouncement(author.meta, paymentOpening(scheme), a));
      assert.ok(!verifiesAnnouncement(author.meta, opening, { ...a, to: '0x' + '00'.repeat(20) }));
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
      assert.ok(!verifiesAnnouncement(author.meta, opening, altered));
      assert.ok(!canRecover(author, altered));
    }
    if (scheme === 3) {
      assert.ok(!verifiesAnnouncement(author.meta, { esk: opening.esk }, a));
      assert.ok(!verifiesAnnouncement(author.meta, { ...opening, m: randomBytes(32) }, a));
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
