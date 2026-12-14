import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { localChain } from './local-chain.mjs';
import { announce, commitment, paymentOpening, recipient, recoverSpendKey } from './stealth.mjs';
import { announceRequest, createVerifier, readAnnouncement, transfer } from './verifier.mjs';

const parent = 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG';
const feeTo = '0x' + 'ab'.repeat(20);
const sink = '0x' + 'cd'.repeat(20);

function policy(chain, author, asset) {
  return {
    chainId: 31337n, sender: chain.payerAddress, meta: author.meta, parent, announcer: chain.announcer, feeTo,
    ...(asset === 'native' ? { amount: 10n ** 16n, feeAmount: 25n * 10n ** 13n }
      : { token: chain.token, amount: 1000n, feeAmount: 25n }),
  };
}

async function prepare(chain, context) {
  const { meta, token, amount, feeAmount, feeTo, parent } = context;
  const opening = paymentOpening(meta.scheme);
  const announcement = announce(meta, opening);
  const notice = await chain.send(announceRequest(chain.announcer, announcement));
  const tipSalt = randomBytes(32);
  const feeSalt = randomBytes(32);
  const tip = transfer(token, announcement.to, amount, commitment(parent, 'tip', tipSalt));
  const fee = transfer(token, feeTo, feeAmount, commitment(parent, 'fee', feeSalt));
  return { notice, opening, tipSalt, feeSalt, tip, fee };
}

async function pay(chain, prepared) {
  const fee = await chain.send(prepared.fee);
  const tip = await chain.send(prepared.tip);
  return { ...prepared, tip, fee };
}

for (const scheme of [1, 3]) {
  for (const asset of ['native', 'token']) {
    test('scheme ' + scheme + ' / ' + asset + ' — payment, fee, recovery and signed spend', async t => {
      const chain = await localChain();
      const author = recipient(scheme);
      const context = policy(chain, author, asset);
      const check = createVerifier(chain.lookup);
      const prepared = await prepare(chain, context);
      const event = readAnnouncement(chain.lookup(prepared.notice), chain.announcer);
      // A valid event is already present. No money has moved yet.
      assert.ok(recoverSpendKey(author, event));
      assert.equal(await chain.balance(event.to), 0n);
      const unpaid = { ...prepared, tip: prepared.notice, fee: await chain.send(prepared.fee) };
      assert.equal(check(context, unpaid), 'invalid tip');

      const claim = { ...unpaid, tip: await chain.send(prepared.tip) };
      assert.equal(check({ ...context, chainId: 1n }, claim), 'invalid transaction');
      assert.equal(check({ ...context, sender: sink }, claim), 'invalid transaction');
      assert.equal(check({ ...context, meta: recipient(scheme).meta }, claim), 'invalid receiver');
      assert.equal(check({ ...context, parent: parent + 'x' }, claim), 'invalid tip');
      assert.equal(check({ ...context, amount: context.amount + 1n }, claim), 'invalid tip');
      assert.equal(check({ ...context, feeTo: sink }, claim), 'invalid fee');
      assert.equal(check({ ...context, feeAmount: context.feeAmount + 1n }, claim), 'invalid fee');
      assert.equal(check({ ...context, announcer: sink }, claim), 'invalid receiver');
      assert.equal(check(context, { ...claim, fee: claim.tip }), 'reused transaction');
      assert.equal(check(context, { ...claim, feeSalt: randomBytes(32) }), 'invalid fee');
      assert.equal(check(context, { ...claim, tipSalt: randomBytes(32) }), 'invalid tip');
      assert.equal(check(context, { ...claim, tipSalt: undefined }), 'malformed claim');
      assert.equal(check(context, { ...claim, opening: paymentOpening(scheme) }), 'invalid receiver');
      assert.equal(check(context, claim), 'accepted');
      assert.equal(check(context, claim), 'reused transaction');

      // Only the recipient's secrets and a public log are used to recover the key.
      const key = recoverSpendKey(author, event);
      assert.ok(key);
      let spend;
      if (context.token) {
        assert.equal(await chain.balance(event.to), 0n);
        // Model the gas problem explicitly. This visible top-up links addresses.
        await chain.send({ to: event.to, value: 2n * 10n ** 15n });
        spend = await chain.send(transfer(context.token, sink, context.amount), key);
        const overdraw = await chain.send(transfer(context.token, sink, 1n), key);
        assert.equal(chain.lookup(overdraw).status, 0);
      } else {
        assert.equal(await chain.balance(event.to), context.amount);
        assert.equal(await chain.balance(feeTo), context.feeAmount);
        spend = await chain.send({ to: sink, value: context.amount / 2n }, key);
        assert.equal(await chain.balance(sink), context.amount / 2n);
      }
      assert.equal(chain.lookup(spend).from, event.to);
      assert.equal(chain.lookup(spend).status, 1);
      t.diagnostic(['notice', 'fee', 'tip'].map(k => k + ' gas ' + chain.lookup(claim[k]).gas).join(', '));
    });
  }
}

test('a confirmed transfer to a different wallet cannot back a valid announcement', async () => {
  const chain = await localChain();
  const context = policy(chain, recipient(3), 'token');
  const prepared = await prepare(chain, context);
  const binding = commitment(parent, 'tip', prepared.tipSalt);
  const redirected = transfer(chain.token, sink, context.amount, binding);
  const claim = await pay(chain, { ...prepared, tip: redirected });
  assert.equal(chain.lookup(claim.tip).status, 1);
  const check = createVerifier(chain.lookup);
  assert.equal(check(context, claim), 'invalid tip');
  const tip = await chain.send(prepared.tip);
  assert.equal(check(context, { ...claim, tip }), 'accepted');
});

test('a reverted contract transfer cannot back a claim', async () => {
  const chain = await localChain();
  const context = { ...policy(chain, recipient(1), 'token'), amount: 1_000_001n };
  const claim = await pay(chain, await prepare(chain, context));
  assert.equal(chain.lookup(claim.tip).status, 0);
  assert.equal(createVerifier(chain.lookup)(context, claim), 'invalid transaction');
});

test('two fresh ephemeral keys cannot justify counting one fee twice', async () => {
  const chain = await localChain();
  const context = policy(chain, recipient(1), 'native');
  const first = await pay(chain, await prepare(chain, context));
  const second = await pay(chain, await prepare(chain, context));
  const reused = { ...second, fee: first.fee, feeSalt: first.feeSalt };
  const marker = claim => keccak_256(Buffer.concat([Buffer.from('bitsocial-tip'), claim.opening.esk]));
  assert.notDeepEqual(marker(first), marker(reused));
  assert.equal(createVerifier(chain.lookup)(context, reused), 'accepted'); // No prior history.
  const check = createVerifier(chain.lookup);
  assert.equal(check(context, first), 'accepted');
  assert.equal(check(context, reused), 'reused transaction');
  assert.equal(check(context, { ...first, fee: second.fee, feeSalt: second.feeSalt }), 'reused transaction');
  assert.equal(check(context, second), 'accepted');
});
