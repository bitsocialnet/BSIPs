import { randomBytes, randomInt } from 'node:crypto';
import { localChain } from '../local-chain.mjs';
import { announce, commitment, paymentOpening, recipient } from '../stealth.mjs';
import { announceRequest, transfer } from '../verifier.mjs';

function shuffled(items) {
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export async function fixture(asset) {
  const chain = await localChain();
  const author = recipient(1);
  const context = {
    parent: 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG',
    chainId: 31337n, sender: chain.payerAddress, announcer: chain.announcer,
    ...(asset === 'token' ? { token: chain.token, amount: 1000n, feeAmount: 25n }
      : { amount: 10n ** 16n, feeAmount: 25n * 10n ** 13n }),
    feeTo: '0x' + 'ab'.repeat(20),
    meta: author.meta,
  };
  // Two tips for this comment and two for another. All share one payer, amount and fee policy.
  const claims = [];
  const plans = [];
  for (let i = 0; i < 4; i++) {
    const meta = i < 2 ? author.meta : recipient(1).meta;
    const parent = i < 2 ? context.parent : 'other comment';
    const opening = paymentOpening(1);
    const tipSalt = randomBytes(32);
    const feeSalt = randomBytes(32);
    const a = announce(meta, opening);
    plans.push({
      notice: announceRequest(chain.announcer, a),
      tip: transfer(context.token, a.to, context.amount, commitment(parent, 'tip', tipSalt)),
      fee: transfer(context.token, context.feeTo, context.feeAmount, commitment(parent, 'fee', feeSalt)),
    });
    claims.push({ opening, tipSalt, feeSalt });
  }
  for (const plan of shuffled(plans)) await chain.send(plan.notice);
  const pairs = plans.map((_, i) => ['tip', 'fee'].map(role => ({ i, role })));
  // Scatter the native transfers. In the token fixture, place each pair in two
  // consecutive blocks to test the effect of knowing a narrow time interval.
  const order = asset === 'token' ? shuffled(pairs).flatMap(shuffled) : shuffled(pairs.flat());
  for (const { i, role } of order) claims[i][role] = await chain.send(plans[i][role]);
  return { context, chain, claims };
}
