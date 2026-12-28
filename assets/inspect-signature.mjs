// Standalone BSIP-2 signature and field coverage check for JSON records.
// No schema, identity, replay, CID, authorization or embedded-record checks.
import { readFileSync } from 'node:fs';
import { ed25519 } from '@noble/curves/ed25519.js';
import { encode } from 'cborg';

// Only a stored comment allows unsigned community fields and unknown extensions.
// BSIP-2, Common publication fields and Author-set comment fields.
const authorFields = new Set([
  'timestamp', 'protocolVersion', 'author', 'communityPublicKey', 'communityName',
  'title', 'content', 'link', 'linkWidth', 'linkHeight', 'linkHtmlTagName', 'flairs',
  'spoiler', 'nsfw', 'parentCid', 'postCid', 'quotedCids', 'crosspost', 'gallery',
]);

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const decode = (value, size) => {
  if (typeof value !== 'string' || value.length !== Math.ceil(size * 4 / 3)) return;
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length === size && bytes.toString('base64').replace(/=+$/, '') === value) return bytes;
};

export const inspectSignature = (record, mode = 'strict') => {
  if (mode !== 'strict' && mode !== 'comment-record') return { error: 'mode' };
  if (!isObject(record) || !isObject(record.signature)) return { error: 'record' };
  if (mode === 'comment-record' && (!Number.isInteger(record.depth) || record.depth < 0)) return { error: 'record' };
  const { type, publicKey, signature, signedPropertyNames } = record.signature;
  if (type !== 'ed25519' || !Array.isArray(signedPropertyNames) ||
      !signedPropertyNames.every((name) => typeof name === 'string' && name !== 'signature')) {
    return { error: 'record' };
  }
  const key = decode(publicKey, 32);
  const proof = decode(signature, 64);
  if (!key || !proof) return { error: 'encoding' };

  const names = new Set(signedPropertyNames);
  const signed = [];
  const unsigned = [];
  for (const [name, value] of Object.entries(record)) {
    if (name === 'signature') continue;
    if (!names.has(name) && (mode === 'strict' || authorFields.has(name))) return { error: 'coverage' };
    // Listed absent properties contribute no bytes. Neither do top-level nulls.
    if (names.has(name) && value !== null) signed.push([name, value]);
    else unsigned.push(name);
  }
  try {
    const message = encode(Object.fromEntries(signed));
    if (ed25519.Point.fromBytes(key, true).isSmallOrder() ||
        !ed25519.verify(proof, message, key, { zip215: true })) return { error: 'signature' };
    return { publicKey, unsigned };
  } catch {
    return { error: 'signature' };
  }
};

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--comment-record')) {
    console.error('Usage: node assets/inspect-signature.mjs [--comment-record] < record.json');
    process.exitCode = 2;
  } else {
    let result;
    try {
      const input = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(0));
      result = inspectSignature(JSON.parse(input), args.length ? 'comment-record' : 'strict');
    } catch {
      result = { error: 'input' };
    }
    console.log(JSON.stringify(result));
    if (result.error) process.exitCode = 1;
  }
}
