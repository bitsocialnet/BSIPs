import { decodeEventLog, encodeFunctionData, erc20Abi, parseAbi, toHex } from 'viem';
import { commitment, verifiesAnnouncement } from './stealth.mjs';

const abi = parseAbi([
  'function announce(uint256 schemeId, address to, bytes key, bytes metadata)',
  'event Announcement(uint256 indexed schemeId, address indexed to, address indexed caller, bytes key, bytes metadata)',
]);

export function announceRequest(announcer, announcement) {
  const { scheme, to, ephemeralPubKey, tag } = announcement;
  return { to: announcer, data: encodeFunctionData({
    abi, functionName: 'announce', args: [BigInt(scheme), to, toHex(ephemeralPubKey), toHex(tag, { size: 1 })],
  }) };
}

// Decode only the expected announcer's event. The tag is the first byte; a
// sender's optional metadata can never count as evidence of payment.
export function readAnnouncement(tx, announcer) {
  if (tx?.status !== 1 || tx.to !== announcer || tx.logs.length !== 1) return;
  const [log] = tx.logs;
  if (log.address !== announcer) return;
  const { args } = decodeEventLog({ abi, ...log });
  if (args.caller.toLowerCase() !== tx.from || args.metadata.length < 4) return;
  return {
    scheme: Number(args.schemeId), to: args.to.toLowerCase(),
    ephemeralPubKey: Buffer.from(args.key.slice(2), 'hex'),
    tag: Number.parseInt(args.metadata.slice(2, 4), 16),
  };
}

export function transfer(token, to, amount, binding = '') {
  if (!token) return { to, value: amount, data: '0x' + binding };
  const call = encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to, amount] });
  return { to: token, value: 0n, data: call + binding };
}

// The experiment allows exactly one direct transfer, with 32 trailing bytes of
// commitment. Check executed effects independently of the transaction input.
export function paid(tx, token, to, amount, binding) {
  if (amount <= 0n || !to) return false;
  const request = transfer(token, to, amount, binding);
  if (tx.to !== request.to || tx.value !== request.value || tx.input !== request.data) return false;
  if (!token) return true;
  if (tx.logs.length !== 1 || tx.logs[0].address !== token) return false;
  const { eventName, args } = decodeEventLog({ abi: erc20Abi, ...tx.logs[0] });
  return eventName === 'Transfer' && args.from.toLowerCase() === tx.from &&
    args.to.toLowerCase() === to && args.value === amount;
}

// One instance per community. lookup is the node's own chain index; context
// comes from the signed posts and policy in a real integration. Neither is
// supplied by the tipper. This fixture supports one separate fee in the same asset.
export function createVerifier(lookup) {
  const used = new Set();
  return function check(context, claim) {
    try {
      const { sender, meta, chainId, parent, token, amount, feeAmount, feeTo, announcer } = context;
      const tip = lookup(claim.tip);
      const fee = lookup(claim.fee);
      const notice = lookup(claim.notice);
      if (![tip, fee, notice].every(tx => tx?.chainId === chainId && tx.status === 1 && tx.from === sender)) {
        return 'invalid transaction';
      }
      const ids = [tip, fee].map(tx => chainId + '/' + tx.hash);
      if (ids[0] === ids[1] || ids.some(id => used.has(id))) return 'reused transaction';
      const announcement = readAnnouncement(notice, announcer);
      if (!announcement || !verifiesAnnouncement(meta, claim.opening, announcement)) {
        return 'invalid receiver';
      }
      if (announcement.to === feeTo || announcement.to === sender ||
          !paid(tip, token, announcement.to, amount, commitment(parent, 'tip', claim.tipSalt))) {
        return 'invalid tip';
      }
      if (!paid(fee, token, feeTo, feeAmount, commitment(parent, 'fee', claim.feeSalt))) return 'invalid fee';
      // No await between the duplicate checks and both inserts. This is local,
      // in-memory duplicate detection, not a publicly verifiable receipt.
      for (const id of ids) used.add(id);
      return 'accepted';
    } catch {
      return 'malformed claim';
    }
  };
}
