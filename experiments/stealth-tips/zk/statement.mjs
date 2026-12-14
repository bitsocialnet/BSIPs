// Both sides build these trees from a fixed window in their own authenticated chain
// view. No transaction IDs, paths or roots are taken from the published proof.
import { decodeFunctionData, erc20Abi } from 'viem';
import { secp256k1 as ec } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { paid, readAnnouncement } from '../verifier.mjs';

const bytes = s => Buffer.from(s.slice(2), 'hex');
const hash = (...parts) => Buffer.from(keccak_256(Buffer.concat(parts)));
const pair = (left, right) => hash(Buffer.of(1), left, right);

function tree(rows, role) {
  if (rows.length !== 4) throw new Error('expected exactly four ' + role + ' candidates');
  rows.sort(Buffer.compare);
  const leaves = rows.map(row => hash(Buffer.of(0), row));
  const branches = [pair(leaves[0], leaves[1]), pair(leaves[2], leaves[3])];
  return {
    root: pair(...branches),
    open(tx) {
      const i = rows.findIndex(row => row.subarray(0, 32).equals(bytes(tx)));
      if (i < 0) throw new Error('missing ' + role + ' transfer');
      return {
        [role]: rows[i],
        [role + '_path']: [leaves[i ^ 1], branches[(i >> 1) ^ 1]],
        [role + '_right']: [Boolean(i & 1), Boolean(i & 2)],
      };
    },
  };
}

function xy(compressed) {
  const key = Buffer.from(ec.Point.fromBytes(compressed).toBytes(false));
  return [key.subarray(1, 33), key.subarray(33)];
}

export function candidates(window, context) {
  const { chainId, sender, announcer, feeTo, amount, feeAmount, token } = context;
  const confirmed = window.filter(tx => tx.chainId === chainId && tx.status === 1 && tx.from === sender);
  const notices = new Map();
  for (const tx of confirmed) {
    const notice = readAnnouncement(tx, announcer);
    if (notice?.scheme !== 1 || notice.ephemeralPubKey.length !== 33) continue;
    // This small fixture requires one unambiguous announcement per destination.
    if (notices.has(notice.to)) throw new Error('ambiguous announcement');
    notices.set(notice.to, notice);
  }

  const tips = [];
  const fees = [];
  for (const tx of confirmed) {
    // Require exactly a direct send or transfer(address,uint256) plus the binding.
    if (tx.input.length !== (token ? 202 : 66)) continue;
    let to = tx.to;
    if (token) {
      if (tx.to !== token || !tx.input.startsWith('0xa9059cbb')) continue;
      to = decodeFunctionData({ abi: erc20Abi, data: tx.input }).args[0].toLowerCase();
    }
    const binding = tx.input.slice(-64);
    const row = [bytes(tx.hash), Buffer.from(binding, 'hex')];
    if (to === feeTo && paid(tx, token, feeTo, feeAmount, binding)) fees.push(Buffer.concat(row));
    const a = notices.get(to);
    if (a && to !== sender && to !== feeTo && paid(tx, token, to, amount, binding)) {
      tips.push(Buffer.concat([...row, bytes(to), a.ephemeralPubKey, Buffer.of(a.tag)]));
    }
  }
  return { tips, fees };
}

export function statement(window, context) {
  const { chainId, sender, feeTo, amount, feeAmount, meta } = context;
  const parent = Buffer.from(context.parent);
  if (parent.length !== 46 || meta.scheme !== 1 || amount <= 0n || feeAmount <= 0n ||
      feeTo === sender) throw new Error('unsupported statement');
  const chain = Buffer.alloc(8);
  chain.writeBigUInt64BE(chainId);
  const { tips, fees } = candidates(window, context);
  const tip = tree(tips, 'tip');
  const fee = tree(fees, 'fee');
  return {
    inputs: { chain, parent, spend: xy(meta.spend), view: xy(meta.view), tip_root: tip.root, fee_root: fee.root },
    witness(claim) {
      return {
        ...tip.open(claim.tip), ...fee.open(claim.fee),
        tip_salt: claim.tipSalt, fee_salt: claim.feeSalt, esk: claim.opening.esk,
      };
    },
  };
}

// Independent JS check of each public output. The salt is fixed by the on-chain
// commitment. A bare hash of a public tx hash would reveal which payment was used.
export const nullifier = (chain, tx, salt) => hash(Buffer.from('bsips/88/reuse/'), chain, bytes(tx), salt);
