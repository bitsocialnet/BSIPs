// Local experiment for BSIPs #88. Only use synthetic inputs. No wallet or network.
import { randomBytes } from 'node:crypto';
import { secp256k1 as ec } from '@noble/curves/secp256k1.js';
import { keccak_256, sha3_256 } from '@noble/hashes/sha3.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { ml_kem768 as kem } from '@noble/post-quantum/ml-kem.js';

const scalar = bytes => BigInt('0x' + Buffer.from(bytes).toString('hex'));
const address = point => '0x' + Buffer.from(keccak_256(point.toBytes(false).subarray(1))).subarray(12).toString('hex');
const digest = (hash, domain, ...fields) => hash(Buffer.concat([Buffer.from(domain), ...fields]));

export function recipient(scheme) {
  if (scheme !== 1 && scheme !== 3) throw new Error('unknown scheme');
  const spend = ec.keygen();
  const view = ec.keygen();
  const pq = scheme === 3 ? kem.keygen() : undefined;
  return {
    meta: { scheme, spend: spend.publicKey, view: view.publicKey, ek: pq?.publicKey },
    keys: { spend: spend.secretKey, view: view.secretKey, dk: pq?.secretKey },
  };
}

// Private to the sender and the verifying node. Never put this in a public tip.
export function paymentOpening(scheme) {
  return { esk: ec.utils.randomSecretKey(), m: scheme === 3 ? randomBytes(32) : undefined };
}

function derive(meta, sharedPoint, ephemeralPubKey, kemSecret) {
  if (meta.scheme === 1) {
    const hash = keccak_256(sharedPoint); // Compressed ECDH point as in Ephemeral's scheme 1.
    return { offset: scalar(hash), tag: hash[0] };
  }
  // ERC-8441 sections 1 and 2.4. The wire field is epk || ciphertext.
  const secret = digest(sha3_256, 'pq-stealth/hybrid-payment/v1',
    sharedPoint.subarray(1), kemSecret, ephemeralPubKey, meta.view, meta.ek);
  const offset = scalar(digest(sha256, 'pq-stealth/offset/v1', secret));
  if (offset === 0n || offset >= ec.Point.Fn.ORDER) throw new Error('invalid offset');
  return { offset, tag: digest(sha256, 'pq-stealth/view-tag/v1', secret)[0] };
}

// The node can rerun the sender calculation with the public meta-address and private opening.
export function announce(meta, { esk, m }) {
  if (meta.scheme !== 1 && meta.scheme !== 3) throw new Error('unknown scheme');
  if (meta.scheme === 3 && m?.length !== 32) throw new Error('missing ML-KEM randomness');
  const epk = ec.getPublicKey(esk);
  const pq = meta.scheme === 3 ? kem.encapsulate(meta.ek, m) : undefined;
  const ephemeralPubKey = pq ? Buffer.concat([epk, pq.cipherText]) : Buffer.from(epk);
  const point = ec.getSharedSecret(esk, meta.view, true);
  const { offset, tag } = derive(meta, point, ephemeralPubKey, pq?.sharedSecret);
  const destination = ec.Point.fromBytes(meta.spend).add(ec.Point.BASE.multiply(offset));
  return { scheme: meta.scheme, ephemeralPubKey, tag, to: address(destination) };
}

export function verifiesReceiver(meta, opening, announcement, paidTo) {
  if (meta.scheme !== announcement.scheme || paidTo !== announcement.to) return false;
  try {
    const expected = announce(meta, opening);
    return expected.to === paidTo && expected.tag === announcement.tag &&
      expected.ephemeralPubKey.equals(announcement.ephemeralPubKey);
  } catch {
    return false;
  }
}

// The recipient has only its own keys and the public announcement. Derive the spending
// scalar independently and check its address without returning or logging the scalar.
export function canRecover({ meta, keys }, { scheme, ephemeralPubKey, tag, to }) {
  if (meta.scheme !== scheme || ephemeralPubKey.length !== (scheme === 3 ? 1121 : 33)) return false;
  try {
    const point = ec.getSharedSecret(keys.view, ephemeralPubKey.subarray(0, 33), true);
    const pq = scheme === 3 ? kem.decapsulate(ephemeralPubKey.subarray(33), keys.dk) : undefined;
    const derived = derive(meta, point, ephemeralPubKey, pq);
    const sk = (scalar(keys.spend) + derived.offset) % ec.Point.Fn.ORDER;
    return tag === derived.tag && sk !== 0n && address(ec.Point.BASE.multiply(sk)) === to;
  } catch {
    return false;
  }
}

// BSIP-24 "The parent binding". Fees and the tip carry the same 65-byte suffix.
export function v1Suffix(parentCid) {
  const hash = Buffer.from(keccak_256(Buffer.from(parentCid))).toString('hex');
  return '0xa1616da16762736f2d7469705820' + hash + '002e02' + '8021'.repeat(8);
}

// Experimental replacement for the public CID hash. Fixed-size role and per-transfer
// opening, then the exact CID bytes. No proposed wire encoding or version number.
export function commitment(parentCid, role, salt) {
  if (role !== 'tip' && role !== 'fee') throw new Error('invalid role');
  if (!(salt instanceof Uint8Array) || salt.length !== 32) throw new Error('invalid salt');
  return Buffer.from(digest(keccak_256, 'bsips/88/parent/', Buffer.from(role), salt,
    Buffer.from(parentCid))).toString('hex');
}
