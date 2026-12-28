// @ts-check
// Check the BSIP test vectors in this directory with Node built-ins only, independently of pkc-js:
// test keys and addresses, CBOR signing bytes and Ed25519 signatures, comment CIDs (BSIP-2),
// publication signatures, field coverage and signer permissions (BSIP-6 through BSIP-9),
// edits in updates and crosspost records (BSIP-5 and BSIP-12), page sizes (BSIP-3), community lists
// (BSIP-15), name verification and delegation (BSIP-10, BSIP-11), challenge request
// encryption (BSIP-4), directory snapshots (BSIP-19), author wallet proofs
// (BSIP-22: Keccak-256 and secp256k1 recovery implemented here in BigInt), and the Bitsocial
// account derivation, encrypted key and key proof (BSIP-26). The `pkcJs` fields record what pkc-js
// returned when the vectors were generated and are not re-checked here.
//
// Usage: node assets/verify-vectors.mjs (Node 24.7 or later also checks BSIP-26's Argon2id step)
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';

const load = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const fromHex = (h) => Buffer.from(h, 'hex');
const hex = (bytes) => Buffer.from(bytes).toString('hex');

const failures = [];
let checks = 0;
const check = (label, ok) => {
  checks++;
  if (!ok) failures.push(label);
};

// JSON stand-in for a CBOR byte string: { "bytesHex": "..." }
const revive = (v) => {
  if (Array.isArray(v)) return v.map(revive);
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    if (keys.length === 1 && keys[0] === 'bytesHex') return fromHex(v.bytesHex);
    return Object.fromEntries(keys.map((k) => [k, revive(v[k])]));
  }
  return v;
};

// --- keys and addresses ---

const ED25519_PKCS8 = fromHex('302e020100300506032b657004220420');
const ED25519_SPKI = fromHex('302a300506032b6570032100');
const X25519_PKCS8 = fromHex('302e020100300506032b656e04220420');
const X25519_SPKI = fromHex('302a300506032b656e032100');
const privateKey = (prefix, raw) => crypto.createPrivateKey({ key: Buffer.concat([prefix, raw]), format: 'der', type: 'pkcs8' });
const publicKey = (prefix, raw) => crypto.createPublicKey({ key: Buffer.concat([prefix, raw]), format: 'der', type: 'spki' });
const rawPublicKey = (key) => crypto.createPublicKey(key).export({ format: 'der', type: 'spki' }).subarray(-32);

const ed25519PublicKey = (seed) => rawPublicKey(privateKey(ED25519_PKCS8, seed));
const ed25519Verify = (message, signature, pub) => {
  try {
    return crypto.verify(null, message, publicKey(ED25519_SPKI, pub), signature);
  } catch {
    return false;
  }
};

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const base58btc = (bytes) => {
  let n = BigInt('0x' + (hex(bytes) || '0'));
  let out = '';
  for (; n > 0n; n /= 58n) out = B58[Number(n % 58n)] + out;
  for (const b of bytes) {
    if (b !== 0) break;
    out = '1' + out;
  }
  return out;
};

// libp2p PeerId of an Ed25519 key: identity multihash of the protobuf public key (BSIP-10, BSIP-4).
const peerIdBytes = (pub) => Buffer.concat([fromHex('002408011220'), pub]);

const checkKey = (label, key) => {
  const pub = ed25519PublicKey(fromHex(key.privateKeyHex));
  check(`${label}: privateKeyBase64`, Buffer.from(key.privateKeyBase64, 'base64').equals(fromHex(key.privateKeyHex)));
  check(`${label}: publicKeyHex`, hex(pub) === key.publicKeyHex);
  check(`${label}: publicKeyBase64`, Buffer.from(key.publicKeyBase64, 'base64').equals(pub));
  check(`${label}: address`, base58btc(peerIdBytes(pub)) === key.address);
};

// --- CBOR, as cborg encodes with pkc-js's options ---

// Exact IEEE 754 half-precision bits of x, or undefined when x is not exactly representable.
const float16Bits = (x) => {
  if (Number.isNaN(x)) return 0x7e00;
  const sign = x < 0 || Object.is(x, -0) ? 0x8000 : 0;
  const a = Math.abs(x);
  if (a === Infinity) return sign | 0x7c00;
  if (a === 0) return sign;
  const e = Math.floor(Math.log2(a));
  if (e > 15) return undefined;
  const mantissa = e >= -14 ? (a / 2 ** e - 1) * 1024 : a / 2 ** -24;
  if (!Number.isInteger(mantissa) || mantissa < 0 || mantissa >= 1024) return undefined;
  return sign | (e >= -14 ? (e + 15) << 10 : 0) | mantissa;
};

const utf8Compare = (a, b) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length - y.length || Buffer.compare(x, y);
};

const cbor = (value) => {
  const parts = [];
  const head = (major, n) => {
    const big = BigInt(n);
    if (big < 24n) parts.push(Buffer.from([(major << 5) | Number(big)]));
    else if (big < 0x100n) parts.push(Buffer.from([(major << 5) | 24, Number(big)]));
    else if (big < 0x10000n) parts.push(Buffer.from([(major << 5) | 25]), Buffer.from([Number(big >> 8n), Number(big & 0xffn)]));
    else if (big < 0x100000000n) {
      const b = Buffer.alloc(5);
      b[0] = (major << 5) | 26;
      b.writeUInt32BE(Number(big), 1);
      parts.push(b);
    } else {
      const b = Buffer.alloc(9);
      b[0] = (major << 5) | 27;
      b.writeBigUInt64BE(big, 1);
      parts.push(b);
    }
  };
  const encode = (v) => {
    if (v === null) parts.push(Buffer.from([0xf6]));
    else if (v === true) parts.push(Buffer.from([0xf5]));
    else if (v === false) parts.push(Buffer.from([0xf4]));
    else if (typeof v === 'number') {
      // Safe integers (and -0) are CBOR integers; anything else is the shortest exact float.
      if (Number.isSafeInteger(v)) v >= 0 ? head(0, v) : head(1, -1 - v);
      else if (float16Bits(v) !== undefined) parts.push(Buffer.from([0xf9, float16Bits(v) >> 8, float16Bits(v) & 0xff]));
      else if (Math.fround(v) === v) {
        const b = Buffer.alloc(5);
        b[0] = 0xfa;
        b.writeFloatBE(v, 1);
        parts.push(b);
      } else {
        const b = Buffer.alloc(9);
        b[0] = 0xfb;
        b.writeDoubleBE(v, 1);
        parts.push(b);
      }
    } else if (typeof v === 'string') {
      const bytes = Buffer.from(v, 'utf8');
      head(3, bytes.length);
      parts.push(bytes);
    } else if (v instanceof Uint8Array) {
      head(2, v.length);
      parts.push(Buffer.from(v));
    } else if (Array.isArray(v)) {
      head(4, v.length);
      v.forEach(encode);
    } else if (typeof v === 'object') {
      // Map keys sorted shortest first, then bytewise (RFC 7049 canonical).
      const keys = Object.keys(v).sort(utf8Compare);
      head(5, keys.length);
      for (const k of keys) {
        encode(k);
        encode(v[k]);
      }
    } else throw new Error(`cannot encode ${typeof v}`);
  };
  encode(value);
  return Buffer.concat(parts);
};

// The bytes a signature covers (BSIP-2, Signatures): the listed properties that are present and not null.
const signedBytes = (record, signedPropertyNames) =>
  cbor(Object.fromEntries(signedPropertyNames.filter((n) => record[n] !== undefined && record[n] !== null).map((n) => [n, record[n]])));

// --- BSIP-2 signatures ---

const signatures = load('./bsip-2/signature-vectors.json');
signatures.testOnlyKeys.forEach((key) => checkKey(`signature key ${key.label}`, key));
for (const v of signatures.vectors) {
  if (v.examples) {
    for (const e of v.examples) check(`cbor ${JSON.stringify(e.value)}`, hex(cbor(revive(e.value))) === e.cborHex);
    continue;
  }
  const label = `signature ${v.name}`;
  const { signature } = v.object;
  check(`${label}: key`, ed25519PublicKey(fromHex(v.privateKeyHex)).equals(Buffer.from(v.publicKeyBase64, 'base64')));
  check(`${label}: signedPropertyNames`, JSON.stringify(signature.signedPropertyNames) === JSON.stringify(v.signedPropertyNames));
  check(`${label}: signedCborHex`, hex(signedBytes(v.object, signature.signedPropertyNames)) === v.signedCborHex);
  const valid = ed25519Verify(
    fromHex(v.signedCborHex),
    Buffer.from(signature.signature, 'base64'),
    Buffer.from(signature.publicKey, 'base64'),
  );
  check(`${label}: signature valid = ${v.pkcJs.signatureOnly.valid}`, valid === v.pkcJs.signatureOnly.valid);
  if (v.pkcJs.signedByPkcJsHex) {
    const signedBy = fromHex(v.pkcJs.signedByPkcJsHex);
    check(`${label}: signedByPkcJsHex signature`, ed25519Verify(signedBy, Buffer.from(signature.signature, 'base64'), Buffer.from(signature.publicKey, 'base64')));
  }
}

// --- BSIP-2 CIDs ---

// safe-stable-stringify: JSON.stringify with every object's keys sorted by UTF-16 code units.
const stableStringify = (v) => {
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? 'null' : stableStringify(x))).join(',')}]`;
  if (v && typeof v === 'object') {
    const entries = Object.keys(v)
      .sort()
      .filter((k) => v[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(v);
};
const varint = (n) => {
  const out = [];
  for (; n >= 0x80; n = Math.floor(n / 128)) out.push((n % 128) | 0x80);
  out.push(n);
  return Buffer.from(out);
};

const singleChunk = (bytes) => {
  const n = bytes.length;
  // Single-chunk UnixFS file in dag-pb (BSIP-2, Addressing and fetching).
  const inner = Buffer.concat([fromHex('080212'), varint(n), bytes, fromHex('18'), varint(n)]);
  const prefix = Buffer.concat([fromHex('0a'), varint(inner.length), fromHex('080212'), varint(n)]);
  const suffix = Buffer.concat([fromHex('18'), varint(n)]);
  const sha = crypto.createHash('sha256').update(Buffer.concat([prefix, bytes, suffix])).digest();
  const cidV0 = base58btc(Buffer.concat([fromHex('1220'), sha]));
  return { prefix, suffix, sha, cidV0 };
};

const cids = load('./bsip-2/cid-vectors.json');
for (const v of cids.vectors) {
  const label = `cid ${v.name}`;
  const json = stableStringify(v.record);
  const bytes = Buffer.from(json, 'utf8');
  const n = bytes.length;
  const { prefix, suffix, sha, cidV0 } = singleChunk(bytes);
  check(`${label}: deterministicJson`, json === v.deterministicJson);
  check(`${label}: utf8ByteLength`, n === v.utf8ByteLength && n <= 262144);
  check(`${label}: blockPrefixHex`, hex(prefix) === v.blockPrefixHex);
  check(`${label}: blockSuffixHex`, hex(suffix) === v.blockSuffixHex);
  check(`${label}: blockSha256Hex`, hex(sha) === v.blockSha256Hex);
  check(`${label}: cidV0`, cidV0 === v.cidV0);
}

// --- BSIP-6 through BSIP-9 publications ---

// A valid signature alone does not establish field coverage, authorship of the
// targeted comment, or permission to apply the requested moderation or edit.
const allFieldsSigned = (publication) =>
  Object.keys(publication).every((key) => key === 'signature' || publication.signature.signedPropertyNames.includes(key));
const post = cids.vectors.find((v) => v.name === 'post-comment-ipfs');

for (const name of ['vote', 'vote-with-unsigned-extra-field', 'vote-signed-field-altered']) {
  const vote = signatures.vectors.find((v) => v.name === name);
  // The BSIP-2 loop above checks the signature and its exact bytes.
  const covered = allFieldsSigned(vote.object);
  check(`BSIP-6 ${name}: target`, vote.object.commentCid === post.cidV0);
  check(`BSIP-6 ${name}: coverage`, covered === (name !== 'vote-with-unsigned-extra-field'));
  check(`BSIP-6 ${name}: signed vote`, (vote.pkcJs.signatureOnly.valid && covered) === vote.pkcJs.verifyVote.valid);
}

// Evaluate only the role requirements for these examples. The role table is
// the pre-edit state. A name match must use the name in this publication and
// a fresh resolution to its signer, never a runtime address or a cached key.
const roleAllows = (publication, signer, { roles, freshNameLookup }) => {
  const edit = publication.communityEdit;
  const ownerOnly = edit && ['roles', 'name', 'address'].some((key) => Object.hasOwn(edit, key));
  return Object.entries(roles).some(([key, { role }]) => {
    const matches = key === signer || (key === publication.author?.name && freshNameLookup?.[key] === signer);
    return matches && (role === 'owner' || (role === 'admin' && !ownerOnly) || (role === 'moderator' && !edit));
  });
};

for (const [bsip, cases] of [
  [7, ['edit', 'delete', 'different-author', 'altered-content', 'unsigned-delete']],
  [8, ['remove', 'altered-removal']],
  [9, ['title', 'roles', 'altered-title']],
]) {
  const { vectors } = load(`./bsip-${bsip}/publication-vectors.json`);
  for (const name of cases) check(`BSIP-${bsip}: includes ${name}`, vectors.some((v) => v.name === name));
  for (const v of vectors) {
    const label = `BSIP-${bsip} ${v.name}`;
    const { object } = v;
    const { signature } = object;
    const bytes = signedBytes(object, signature.signedPropertyNames);
    const pub = Buffer.from(signature.publicKey, 'base64');
    const valid = ed25519Verify(bytes, Buffer.from(signature.signature, 'base64'), pub);
    check(`${label}: community`, object.communityPublicKey === post.record.communityPublicKey);
    check(`${label}: signedCborHex`, hex(bytes) === v.signedCborHex);
    check(`${label}: signature`, signature.type === 'ed25519' && valid === v.signatureValid);
    check(`${label}: field coverage`, allFieldsSigned(object) === v.allFieldsSigned);
    if (bsip !== 9) check(`${label}: target`, object.commentCid === post.cidV0);
    if (bsip === 7) {
      // The target is signed directly by its author, without an alias.
      const author = Buffer.from(post.record.signature.publicKey, 'base64');
      check(`${label}: comment author`, pub.equals(author) === v.matchesCommentAuthor);
    } else if (valid && v.allFieldsSigned) {
      const signer = base58btc(peerIdBytes(pub));
      if (bsip === 8) {
        const name = object.author.name;
        check(`${label}: unresolved role name`, v.contexts.some((c) =>
          c.roles[name]?.role === 'moderator' && c.freshNameLookup?.[name] === null && c.authorized === false
        ));
      }
      check(`${label}: allowed and denied roles`, v.contexts.some((c) => c.authorized) && v.contexts.some((c) => !c.authorized));
      for (const context of v.contexts) {
        check(`${label}: ${context.name}`, roleAllows(object, signer, context) === context.authorized);
      }
    }
  }
}

// --- BSIP-3 community signatures and page byte limits ---

for (const name of ['community-record', 'community-record-with-unsigned-posts']) {
  const v = signatures.vectors.find((entry) => entry.name === name);
  // Both signatures verify over exactly the listed fields. Adding unsigned
  // posts still invalidates the community record.
  check(`BSIP-3 ${name}: coverage`, allFieldsSigned(v.object) === (name === 'community-record'));
  check(`BSIP-3 ${name}: signed community`, (v.pkcJs.signatureOnly.valid && allFieldsSigned(v.object)) === v.pkcJs.verifyCommunity.valid);
}

// Add insignificant ASCII spaces before the final brace to exercise byte
// limits without changing any signed value. The input includes non-ASCII text.
const checkSizeBoundary = (label, record, padding, limit) => {
  const json = JSON.stringify(record);
  const padded = json.slice(0, -1) + ' '.repeat(padding) + '}';
  check(`${label}: exactly at the limit`, Buffer.byteLength(padded, 'utf8') === limit);
  check(`${label}: one byte over`, Buffer.byteLength(padded + ' ', 'utf8') === limit + 1);
};
const update = cids.vectors.find((v) => v.name === 'comment-update');
const page = { comments: [{ comment: post.record, commentUpdate: update.record }] };
check('BSIP-3 page: update targets post', update.record.cid === post.cidV0);
check('BSIP-3 page: UTF-8 bytes', Buffer.byteLength(JSON.stringify(page)) === 1706);
const pagePadding = [1046870, 2095446, 4192598, 8386902, 16775510, 33552726, 33552726];
for (const [hops, padding] of pagePadding.entries()) {
  const limit = Math.min(2 ** hops, 32) * 1024 * 1024;
  checkSizeBoundary(`BSIP-3 page after ${hops} nextCid hops`, page, padding, limit);
}

// --- BSIP-5 edits in updates and BSIP-12 crosspost records ---

// Keep the outer signature valid in every example, including a negative
// case. Otherwise a verifier could reject it without examining the embed.
const verifies = (record) => {
  const { signature } = record;
  return signature.type === 'ed25519' && ed25519Verify(
    signedBytes(record, signature.signedPropertyNames),
    Buffer.from(signature.signature, 'base64'),
    Buffer.from(signature.publicKey, 'base64'),
  );
};
const sameSigner = (a, b) => Buffer.from(a.signature.publicKey, 'base64').equals(Buffer.from(b.signature.publicKey, 'base64'));
const updates = load('./bsip-5/nested-vectors.json');
const communityRecord = signatures.vectors.find((v) => v.name === 'community-record').object;
const editErrors = {
  'edit': null, 'wrong-signer': 'author', 'wrong-target': 'target', 'changed-content': 'signature',
  'reserved-state': 'reserved', 'missing-community-key': 'communityPublicKey',
};
for (const [name, error] of Object.entries(editErrors)) {
  check(`BSIP-5: includes ${name}`, updates.vectors.some((v) => v.name === name && v.error === error));
}
for (const { name, object, error } of updates.vectors) {
  const label = `BSIP-5 ${name}`;
  check(`${label}: outer signature and coverage`, verifies(object) && allFieldsSigned(object));
  check(`${label}: signed by the community`, sameSigner(object, communityRecord));
  check(`${label}: target`, object.cid === post.cidV0);
  const { edit } = object;
  check(`${label}: edit coverage`, allFieldsSigned(edit));
  check(`${label}: edit signature`, verifies(edit) === (error !== 'signature'));
  check(`${label}: same author`, sameSigner(edit, post.record) === (error !== 'author'));
  check(`${label}: same target`, (edit.commentCid === object.cid) === (error !== 'target'));
  // These examples use state as a representative reserved member.
  check(`${label}: reserved state`, Object.hasOwn(edit, 'state') === (error === 'reserved'));
  check(`${label}: community key present`, Object.hasOwn(edit, 'communityPublicKey') === (error !== 'communityPublicKey'));
}

// The author-signable names in BSIP-12, tier 1, check 3. Community-set
// fields such as depth and unknown extensions do not require a signature.
const signable = new Set([
  'title', 'content', 'link', 'linkWidth', 'linkHeight', 'linkHtmlTagName', 'flairs', 'spoiler', 'nsfw',
  'parentCid', 'postCid', 'quotedCids', 'crosspost', 'gallery', 'author', 'communityPublicKey',
  'communityName', 'timestamp', 'protocolVersion',
]);
const crossposts = load('./bsip-12/nested-vectors.json');
const embedErrors = {
  'crosspost': null, 'changed-record': 'cid', 'changed-content': 'signature', 'unsigned-nsfw': 'coverage', 'unknown-extension': null,
};
for (const [name, error] of Object.entries(embedErrors)) {
  check(`BSIP-12: includes ${name}`, crossposts.vectors.some((v) => v.name === name && v.error === error));
}
for (const { name, object, error } of crossposts.vectors) {
  const label = `BSIP-12 ${name}`;
  check(`${label}: outer signature and coverage`, verifies(object) && allFieldsSigned(object));
  const { cid, comment } = object.crosspost;
  if (name === 'crosspost') check(`${label}: original record`, cid === post.cidV0);
  if (name === 'unknown-extension') check(`${label}: extra field present`, Object.hasOwn(comment, 'extraField'));
  const bytes = Buffer.from(stableStringify(comment), 'utf8');
  check(`${label}: single-level example`, !comment.crosspost && bytes.length <= 262144);
  check(`${label}: CID`, (singleChunk(bytes).cidV0 === cid) === (error !== 'cid'));
  check(`${label}: community key`, comment.communityPublicKey === post.record.communityPublicKey);
  const covered = Object.keys(comment).every((key) => !signable.has(key) || comment.signature.signedPropertyNames.includes(key));
  check(`${label}: author field coverage`, covered === (error !== 'coverage'));
  check(`${label}: author signature`, verifies(comment) === (error !== 'signature'));
}

// --- BSIP-15 community lists ---

const lists = load('./bsip-15/list-vectors.json');
for (const name of ['list', 'signed-extensions', 'unsigned-extension', 'altered-entry', 'duplicate-key']) {
  check(`BSIP-15: includes ${name}`, lists.vectors.some((v) => v.name === name));
}
for (const v of lists.vectors) {
  const label = `BSIP-15 ${v.name}`;
  const { signature, communities } = v.object;
  const bytes = signedBytes(v.object, signature.signedPropertyNames);
  const valid = ed25519Verify(bytes, Buffer.from(signature.signature, 'base64'), Buffer.from(signature.publicKey, 'base64'));
  check(`${label}: signedCborHex`, hex(bytes) === v.signedCborHex);
  check(`${label}: signature`, signature.type === 'ed25519' && valid === v.signatureValid);
  check(`${label}: field coverage`, allFieldsSigned(v.object) === v.allFieldsSigned);
  const distinct = new Set(communities.map((entry) => entry.publicKey)).size;
  check(`${label}: distinct keys`, (distinct === communities.length) === v.uniqueKeys);
  // List addressing preserves the original member order, unlike BSIP-2.
  const file = Buffer.from(JSON.stringify(v.object), 'utf8');
  check(`${label}: cidV0`, file.length <= 262144 && singleChunk(file).cidV0 === v.cidV0);
}
const baseList = lists.vectors.find((v) => v.name === lists.sizeLimit.base);
checkSizeBoundary('BSIP-15 list', baseList.object, lists.sizeLimit.spacesBeforeFinalBrace, 2 * 1024 * 1024);

// --- BSIP-10 name verification ---

// Feed the resolver outcomes in the fixtures to the BSIP-10 decision
// procedure. Normalization results are inputs, not an ENSIP-15 implementation.
const names = load('./bsip-10/name-vectors.json');
const spellings = new Map(names.normalizations.map((v) => [v.name, v.normalized]));
const fixtureAddresses = new Set(signatures.testOnlyKeys.map((key) => key.address));
const parseTestRecord = (text) => {
  if (!text) return 'no record';
  const [key, ...fields] = text.split(';').map((field) => field.trim());
  // Only the BSIP-2 test keys appear as valid addresses in these examples.
  if (!fixtureAddresses.has(key)) return 'invalid record';
  for (const field of fields) {
    const pos = field.indexOf('=');
    if (pos < 1 || field.slice(0, pos) === 'publicKey') return 'invalid record';
  }
  return key;
};
const resolveExample = (v) => {
  const capable = v.resolvers.map((id) => names.resolvers[id]).filter((r) => r.canResolve !== false);
  if (!capable.length) return { outcome: 'unsupported', lookups: 0 };
  if (!spellings.has(v.name)) throw new Error(`Missing spelling for ${v.name}`);
  if (capable.some((r) => (r.normalize ?? spellings.get(v.name)) !== v.name)) {
    return { outcome: 'not normalized', lookups: 0 };
  }
  let lookups = 0;
  let absent = false;
  for (const r of capable) {
    lookups++;
    if (r.error === 'timeout') continue;
    const value = parseTestRecord(r.text);
    if (value === 'invalid record') return { outcome: value, lookups };
    if (value === 'no record') absent = true;
    else return { outcome: 'found', publicKey: value, lookups };
  }
  return { outcome: absent ? 'no record' : 'failed', lookups };
};
check('BSIP-10: test signer', names.signer === signatures.testOnlyKeys.find((key) => key.label === 'alice').address);
for (const outcome of ['found', 'failed', 'unsupported', 'not normalized', 'invalid record', 'no record']) {
  check(`BSIP-10: includes ${outcome}`, names.vectors.some((v) => v.outcome === outcome));
}
for (const v of names.vectors) {
  const label = `BSIP-10 ${v.label}`;
  const { outcome, lookups, publicKey } = resolveExample(v);
  const unknown = outcome === 'unsupported' || outcome === 'failed';
  const author = unknown ? 'unknown' : publicKey === names.signer ? 'verified' : 'refuted';
  check(`${label}: lookups`, lookups === v.lookups);
  check(`${label}: outcome`, outcome === v.outcome && publicKey === v.publicKey);
  check(`${label}: author`, author === v.author);
}

// --- BSIP-11 delegation ---

const chains = load('./bsip-11/chain-vectors.json');
const pointerKey = (p) => signatures.testOnlyKeys.find((key) => key.label === p.key);
const addressOf = (publicKey) => base58btc(peerIdBytes(Buffer.from(publicKey, 'base64')));
for (const [label, p] of Object.entries(chains.pointers)) {
  // These IPNS v2 examples have just SignatureV2 and Data (fields 8 and
  // 9). The verification key is embedded in the Ed25519 name.
  const data = cbor({
    TTL: p.ttlNs, Value: Buffer.from(p.value), Sequence: p.sequence,
    Validity: Buffer.from(p.validity), ValidityType: 0,
  });
  const wire = fromHex(p.wireHex);
  const signature = wire.subarray(2, 66);
  const encoded = Buffer.concat([fromHex('4240'), signature, fromHex('4a'), varint(data.length), data]);
  check(`BSIP-11 ${label}: IPNS envelope`, wire.equals(encoded) && wire.length <= 10240);
  const signed = Buffer.concat([Buffer.from('ipns-signature:'), data]);
  check(`BSIP-11 ${label}: IPNS signature`, ed25519Verify(signed, signature, fromHex(pointerKey(p).publicKeyHex)));
}
for (const [label, record] of Object.entries(chains.records)) {
  const bytes = Buffer.from(stableStringify(record.object), 'utf8');
  check(`BSIP-11 ${label}: CID`, bytes.length <= 262144 && singleChunk(bytes).cidV0 === record.cid);
}

// Compare the signed pointers already checked above with the requested
// name and the exact bytes served. Each fixture starts with a fresh reader.
const readChain = (v) => {
  const path = v.path.map((label) => chains.pointers[label]);
  const start = v.start ?? pointerKey(path[0]).address;
  const now = Date.parse(v.at ?? chains.asOf);
  const expired = (p) => !(Date.parse(p.validity) > now);
  let terminal = start;
  for (const [i, p] of path.entries()) {
    if (pointerKey(p).address !== terminal) return { error: 'IPNS signer' };
    if (expired(p)) return { error: 'expiry' };
    if (p.value.startsWith('/ipns/')) {
      if (i > 0) return { error: 'hop limit' };
      terminal = p.value.slice('/ipns/'.length);
    } else if (i !== path.length - 1) return { error: 'path' };
  }
  const { cid, object } = chains.records[v.record];
  if (path.at(-1).value !== '/ipfs/' + cid) return { error: 'CID' };
  if (!allFieldsSigned(object)) return { error: 'coverage' };
  const anchor = object.anchor?.publicKey;
  if (path.length === 2 && anchor !== start) return { error: 'anchor' };
  if (path.length === 1 && anchor && anchor !== start) {
    const proof = chains.pointers[v.proof];
    if (!proof || expired(proof) || pointerKey(proof).address !== anchor || proof.value !== '/ipns/' + terminal) {
      return { error: 'endorsement' };
    }
  }
  if (!verifies(object)) return { error: 'signature' };
  if (addressOf(object.signature.publicKey) !== terminal) return { error: 'terminal signer' };
  if (addressOf(object.encryption.publicKey) !== terminal) return { error: 'encryption key' };
  return { identity: anchor ?? start };
};
for (const name of ['ordinary', 'delegated', 'minter-first', 'revoked-minter', 'two-delegations', 'expired',
  'wrong-anchor-signer', 'different-body', 'missing-claim', 'wrong-anchor', 'wrong-signer', 'wrong-encryption',
  'changed-title', 'unsigned-anchor']) {
  check(`BSIP-11: includes ${name}`, chains.cases.some((v) => v.name === name));
}
for (const v of chains.cases) {
  const result = readChain(v);
  check(`BSIP-11 ${v.name}: chain outcome`, result.error === v.error && result.identity === v.identity);
}

// --- BSIP-19 directory snapshots ---

// The fixtures use exact, already normalized names. Each fetch starts
// from the same held file, including after a rejected or ignored update.
const directories = load('./bsip-19/snapshot-vectors.json');
const rankSnapshot = (snapshot) => {
  const unique = new Map();
  for (const candidate of snapshot.communities) {
    if (!unique.has(candidate.address)) unique.set(candidate.address, candidate);
  }
  return [...unique.values()].sort((a, b) =>
    (b.score ?? 0) - (a.score ?? 0) ||
    (a.addedAt === b.addedAt ? 0 : (a.addedAt ?? Infinity) - (b.addedAt ?? Infinity)) ||
    (a.address < b.address ? -1 : a.address > b.address ? 1 : 0)
  ).map(({ address }) => address);
};
const decideSnapshot = (current, fetched) => {
  if (fetched.schemaVersion !== 1 || fetched.directoryCode !== current.directoryCode ||
      !Number.isInteger(fetched.revision) || fetched.revision < 1 ||
      !Array.isArray(fetched.communities) || !fetched.communities.length) return 'reject';
  if (fetched.revision < current.revision) return 'ignore';
  if (fetched.revision === current.revision) {
    const before = rankSnapshot(current);
    const after = rankSnapshot(fetched);
    if (before[0] !== after[0] || before.length !== after.length ||
        after.some((address) => !before.includes(address))) return 'reject';
  }
  return 'accept';
};
for (const v of directories.cases) {
  const label = `BSIP-19 ${v.name}`;
  const fetched = { ...directories.held, ...v.patch };
  const result = decideSnapshot(directories.held, fetched);
  const order = rankSnapshot(result === 'accept' ? fetched : directories.held);
  check(`${label}: decision`, result === v.result);
  check(`${label}: winner`, order[0] === v.winner);
  if (v.order) check(`${label}: order`, JSON.stringify(order) === JSON.stringify(v.order));
}

// --- BSIP-4 encryption ---

const P = 2n ** 255n - 19n;
const modPow = (b, e) => {
  let r = 1n;
  for (b %= P; e > 0n; e >>= 1n, b = (b * b) % P) if (e & 1n) r = (r * b) % P;
  return r;
};
const littleEndian = (bytes) => BigInt('0x' + (hex(Buffer.from(bytes).reverse()) || '0'));
const toLittleEndian32 = (n) => Buffer.from(n.toString(16).padStart(64, '0'), 'hex').reverse();
// Ed25519 public key to X25519: u = (1 + y) / (1 - y) mod p.
const montgomeryPublicKey = (edPub) => {
  const y = littleEndian(edPub) & ((1n << 255n) - 1n);
  return toLittleEndian32((((1n + y) % P) * modPow((1n - y + P) % P, P - 2n)) % P);
};
// Ed25519 secret key to X25519: the clamped first half of SHA-512(seed).
const montgomerySecret = (seed) => {
  const s = crypto.createHash('sha512').update(seed).digest().subarray(0, 32);
  s[0] &= 248;
  s[31] &= 127;
  s[31] |= 64;
  return s;
};
const aesGcm = (decrypt, key, iv, data, tag) => {
  const cipher = decrypt ? crypto.createDecipheriv('aes-128-gcm', key, iv) : crypto.createCipheriv('aes-128-gcm', key, iv);
  if (decrypt) cipher.setAuthTag(tag);
  const out = Buffer.concat([cipher.update(data), cipher.final()]);
  return decrypt ? out : { ciphertext: out, tag: cipher.getAuthTag() };
};
const decrypts = (key, iv, ciphertext, tag) => {
  try {
    return aesGcm(true, key, iv, ciphertext, tag);
  } catch {
    return undefined;
  }
};

const encryption = load('./bsip-4/encryption-vectors.json');
encryption.testOnlyKeys.forEach((key) => checkKey(`encryption key ${key.label}`, key));
const payload = encryption.vectors.find((v) => !v.negative);
{
  const v = payload;
  const label = `encryption ${v.name}`;
  checkKey(`${label}: sender`, v.sender);
  checkKey(`${label}: recipient`, v.recipient);
  for (const [who, key] of [['sender', v.sender], ['recipient', v.recipient]]) {
    const secret = montgomerySecret(fromHex(key.privateKeyHex));
    check(`${label}: ${who} X25519 private key`, hex(secret) === v[`${who}X25519PrivateKeyHex`]);
    check(`${label}: ${who} X25519 public key`, hex(rawPublicKey(privateKey(X25519_PKCS8, secret))) === v[`${who}X25519PublicKeyHex`]);
    check(`${label}: ${who} Montgomery public key`, hex(montgomeryPublicKey(fromHex(key.publicKeyHex))) === v[`${who}X25519PublicKeyHex`]);
  }
  const shared = (priv, pub) =>
    crypto.diffieHellman({ privateKey: privateKey(X25519_PKCS8, fromHex(priv)), publicKey: publicKey(X25519_SPKI, fromHex(pub)) });
  check(`${label}: shared secret (sender)`, hex(shared(v.senderX25519PrivateKeyHex, v.recipientX25519PublicKeyHex)) === v.sharedSecretHex);
  check(`${label}: shared secret (recipient)`, hex(shared(v.recipientX25519PrivateKeyHex, v.senderX25519PublicKeyHex)) === v.sharedSecretHex);
  check(`${label}: AES key`, v.aesKeyHex === v.sharedSecretHex.slice(0, 32));
  const plaintext = Buffer.from(v.plaintextJson + ' '.repeat(v.paddingLength), 'utf8');
  check(`${label}: plaintext with padding`, hex(plaintext) === v.plaintextWithPaddingHex);
  const { ciphertext, tag } = aesGcm(false, fromHex(v.aesKeyHex), fromHex(v.ivHex), plaintext);
  check(`${label}: ciphertext`, hex(ciphertext) === v.ciphertextHex);
  check(`${label}: tag`, hex(tag) === v.tagHex);
}
for (const v of encryption.vectors.filter((x) => x.negative)) {
  const opened = decrypts(fromHex(payload.aesKeyHex), fromHex(payload.ivHex), fromHex(v.ciphertextHex ?? payload.ciphertextHex), fromHex(v.tagHex ?? payload.tagHex));
  check(`encryption ${v.name}: decryption accepted = ${v.pkcJs.decryptEd25519AesGcm.accepted}`, (opened !== undefined) === v.pkcJs.decryptEd25519AesGcm.accepted);
}

// --- BSIP-4 challenge request envelope ---

const pubsub = load('./bsip-4/pubsub-signature-vectors.json');
pubsub.testOnlyKeys.forEach((key) => checkKey(`pubsub key ${key.label}`, key));
const request = pubsub.vectors.find((v) => !v.negative);
const requestMessage = revive(request.message);
{
  const v = request;
  const label = `pubsub ${v.name}`;
  const message = requestMessage;
  checkKey(`${label}: signer`, v.signerKey);
  check(`${label}: signature.publicKey`, hex(message.signature.publicKey) === v.signaturePublicKeyHex && v.signaturePublicKeyHex === v.signerKey.publicKeyHex);
  check(`${label}: signature.signature`, hex(message.signature.signature) === v.signatureHex);
  check(`${label}: signedPropertyNames`, JSON.stringify(message.signature.signedPropertyNames) === JSON.stringify(v.signedPropertyNames));
  check(`${label}: signedCborHex`, hex(signedBytes(message, v.signedPropertyNames)) === v.signedCborHex);
  check(`${label}: signature valid = ${v.pkcJs.verifyChallengeRequest.valid}`, ed25519Verify(fromHex(v.signedCborHex), fromHex(v.signatureHex), fromHex(v.signaturePublicKeyHex)) === v.pkcJs.verifyChallengeRequest.valid);
  const id = peerIdBytes(fromHex(v.signaturePublicKeyHex));
  check(`${label}: challengeRequestId`, hex(id) === v.challengeRequestId.hex && hex(message.challengeRequestId) === v.challengeRequestId.hex && base58btc(id) === v.challengeRequestId.base58btc);
  check(`${label}: wireMessageCborHex`, hex(cbor(message)) === v.wireMessageCborHex);
  check(
    `${label}: encrypted matches ${v.encryptedFrom}`,
    hex(message.encrypted.ciphertext) === payload.ciphertextHex && hex(message.encrypted.iv) === payload.ivHex && hex(message.encrypted.tag) === payload.tagHex,
  );
}
for (const v of pubsub.vectors.filter((x) => x.negative)) {
  const message = { ...requestMessage };
  if (v.challengeRequestIdHex) message.challengeRequestId = fromHex(v.challengeRequestIdHex);
  if (v.timestamp !== undefined) message.timestamp = v.timestamp;
  const idDerived = Buffer.from(message.challengeRequestId).equals(peerIdBytes(message.signature.publicKey));
  const signatureValid = ed25519Verify(signedBytes(message, message.signature.signedPropertyNames), message.signature.signature, message.signature.publicKey);
  check(`pubsub ${v.name}: valid = ${v.pkcJs.verifyChallengeRequest.valid}`, (idDerived && signatureValid) === v.pkcJs.verifyChallengeRequest.valid);
}

// --- BSIP-22 wallet proofs: Keccak-256 and secp256k1 recovery in BigInt (no dependencies) ---

const M64 = (1n << 64n) - 1n;
const rotl = (x, n) => ((x << BigInt(n)) | (x >> BigInt(64 - n))) & M64;
const KECCAK_RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n, 0x000000000000808bn, 0x0000000080000001n,
  0x8000000080008081n, 0x8000000000008009n, 0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n,
  0x000000000000800an, 0x800000008000000an, 0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
const KECCAK_ROT = [[0, 36, 3, 41, 18], [1, 44, 10, 45, 2], [62, 6, 43, 15, 61], [28, 55, 25, 21, 56], [27, 20, 39, 8, 14]];
const keccakF = (a) => {
  for (const rc of KECCAK_RC) {
    const c = [0, 1, 2, 3, 4].map((x) => a[x] ^ a[x + 5] ^ a[x + 10] ^ a[x + 15] ^ a[x + 20]);
    for (let x = 0; x < 5; x++) {
      const d = c[(x + 4) % 5] ^ rotl(c[(x + 1) % 5], 1);
      for (let y = 0; y < 25; y += 5) a[x + y] ^= d;
    }
    const b = new Array(25);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) b[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(a[x + 5 * y], KECCAK_ROT[x][y]);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) a[x + 5 * y] = b[x + 5 * y] ^ (~b[((x + 1) % 5) + 5 * y] & M64 & b[((x + 2) % 5) + 5 * y]);
    a[0] ^= rc;
  }
};
// Keccak-256 (the original padding byte 0x01, not the 0x06 of NIST SHA3-256).
const keccak256 = (data) => {
  const rate = 136;
  const msg = Buffer.concat([Buffer.from(data), Buffer.alloc(rate - (data.length % rate))]);
  msg[data.length] ^= 0x01;
  msg[msg.length - 1] ^= 0x80;
  const state = new Array(25).fill(0n);
  for (let off = 0; off < msg.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) state[i] ^= msg.readBigUInt64LE(off + 8 * i);
    keccakF(state);
  }
  const out = Buffer.alloc(32);
  for (let i = 0; i < 4; i++) out.writeBigUInt64LE(state[i], 8 * i);
  return out;
};

const SECP_P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
const SECP_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const SECP_G = [0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n, 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n];
const mod = (a, m) => ((a % m) + m) % m;
const modPowN = (b, e, m) => {
  let r = 1n;
  for (b = mod(b, m); e > 0n; e >>= 1n, b = (b * b) % m) if (e & 1n) r = (r * b) % m;
  return r;
};
const inv = (a, m) => modPowN(a, m - 2n, m);
const ecAdd = (p, q) => {
  if (!p) return q;
  if (!q) return p;
  if (p[0] === q[0] && mod(p[1] + q[1], SECP_P) === 0n) return null;
  const l = p[0] === q[0] ? mod(3n * p[0] * p[0] * inv(2n * p[1], SECP_P), SECP_P) : mod((q[1] - p[1]) * inv(q[0] - p[0], SECP_P), SECP_P);
  const x = mod(l * l - p[0] - q[0], SECP_P);
  return [x, mod(l * (p[0] - x) - p[1], SECP_P)];
};
const ecMul = (k, p) => {
  let r = null;
  for (; k > 0n; k >>= 1n, p = ecAdd(p, p)) if (k & 1n) r = ecAdd(r, p);
  return r;
};
const big = (buf) => BigInt('0x' + Buffer.from(buf).toString('hex'));
const be32 = (n) => Buffer.from(n.toString(16).padStart(64, '0'), 'hex');
const ethAddressOfPoint = (q) => '0x' + keccak256(Buffer.concat([be32(q[0]), be32(q[1])])).subarray(12).toString('hex');
const ethAddress = (privateKey) => ethAddressOfPoint(ecMul(big(privateKey), SECP_G));

// EIP-191 personal_sign digest of a UTF-8 string.
const personalDigest = (message) => {
  const body = Buffer.from(message, 'utf8');
  return keccak256(Buffer.concat([Buffer.from(`\x19Ethereum Signed Message:\n${body.length}`), body]));
};

// Recover the signer address from a digest and r, s and a recovery id of 0 or 1; undefined when it fails.
const recoverAddress = (digest, r, s, recId) => {
  if (r < 1n || r >= SECP_N || s < 1n || s >= SECP_N) return undefined;
  const y2 = mod(r ** 3n + 7n, SECP_P);
  let y = modPowN(y2, (SECP_P + 1n) / 4n, SECP_P);
  if (mod(y * y, SECP_P) !== y2) return undefined;
  if (Number(y & 1n) !== recId) y = SECP_P - y;
  const rInv = inv(r, SECP_N);
  const sR = ecMul(s, [r, y]);
  const zG = ecMul(mod(-big(digest), SECP_N), SECP_G);
  const q = ecMul(rInv, ecAdd(sR, zG));
  return q ? ethAddressOfPoint(q) : undefined;
};

// --- BSIP-22 wallet proofs ---

const walletVectors = load('./bsip-22/wallet-proof-vectors.json');
const walletKey = (label, key) => {
  const pub = ed25519PublicKey(fromHex(key.seedHex));
  check(`${label}: signature.publicKey (unpadded base64)`, pub.toString('base64').replace(/=+$/, '') === key.publicKeyBase64Unpadded && !key.publicKeyBase64Unpadded.includes('='));
  check(`${label}: author key address`, base58btc(peerIdBytes(pub)) === key.address && /^12D3KooW[1-9A-HJ-NP-Za-km-z]{44}$/.test(key.address));
};
walletKey('wallet vectors author key', walletVectors.authorKey);
walletKey('wallet vectors other key', walletVectors.otherKey);
check('wallet vectors: wallet address', ethAddress(fromHex(walletVectors.walletPrivateKeyHex)).toLowerCase() === walletVectors.walletAddress.toLowerCase());
check('wallet vectors: Keccak-256 of the empty string', hex(keccak256(Buffer.alloc(0))) === 'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
check(
  'wallet vectors: proof message',
  walletVectors.proofMessage ===
    `{"domainSeparator":"bitsocial-author-wallet","authorPublicKey":"${walletVectors.authorKey.address}","walletAddress":"${walletVectors.walletAddress.toLowerCase()}","timestamp":${walletVectors.timestamp}}`,
);
check('wallet vectors: valid signature is the one in the first valid case', walletVectors.validSignature === walletVectors.cases[0].entry.signature.signature);

// The three outcomes of BSIP-22 Verification, for an entry in a record signed by the key with address `authorKeyAddress`.
const classifyWalletEntry = (entry, authorKeyAddress, verifierTime) => {
  const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
  // Shape of every wallet entry (BSIP-2), whatever its type.
  if (!isObject(entry) || !isObject(entry.signature)) return 'invalid';
  const { address, timestamp, signature } = entry;
  if (typeof address !== 'string' || !Number.isInteger(timestamp) || typeof signature.signature !== 'string' || typeof signature.type !== 'string') return 'invalid';
  if (signature.type !== 'eip191') return 'unknown';
  // eip191 rules.
  if (!/^0x[0-9a-fA-F]{40}$/.test(address) || timestamp < 0) return 'invalid';
  if (timestamp > verifierTime + 300) return 'invalid';
  if (!/^0x[0-9a-fA-F]{130}$/.test(signature.signature)) return 'invalid';
  const raw = fromHex(signature.signature.slice(2));
  const r = BigInt('0x' + hex(raw.subarray(0, 32)));
  const s = BigInt('0x' + hex(raw.subarray(32, 64)));
  const v = raw[64];
  if (v !== 27 && v !== 28) return 'invalid';
  if (s > SECP_N / 2n) return 'invalid';
  const message = `{"domainSeparator":"bitsocial-author-wallet","authorPublicKey":"${authorKeyAddress}","walletAddress":"${address.toLowerCase()}","timestamp":${timestamp}}`;
  const recovered = recoverAddress(personalDigest(message), r, s, v - 27);
  return recovered && recovered.toLowerCase() === address.toLowerCase() ? 'valid' : 'invalid';
};
for (const v of walletVectors.cases) {
  const authorKeyAddress = (v.authorKey === 'other' ? walletVectors.otherKey : walletVectors.authorKey).address;
  check(`wallet proof ${v.name}: ${v.outcome}`, classifyWalletEntry(v.entry, authorKeyAddress, v.verifierTime) === v.outcome);
}

// --- BSIP-26 non-custodial email accounts ---

// crypto.argon2Sync exists from Node 24.7; on older Node the Argon2id step is skipped and the rest is
// checked from the recorded master key.
const accounts = load('./bsip-26/account-vectors.json');
const unpadded = (base64) => !base64.includes('=');
let argon2Skipped = false;
const normalizeEmail = (email) => email.normalize('NFC').trim().toLowerCase().normalize('NFC');
const assignedRanges = load('./bsip-26/unicode-16.0-assigned.json').ranges;
const assigned = (text) => [...text].every((ch) => assignedRanges.some(([first, last]) => ch.codePointAt(0) >= first && ch.codePointAt(0) <= last));
const validEmail = (email) =>
  assigned(email) && Buffer.byteLength(email, 'utf8') <= 254 && !/[\p{White_Space}\p{Cc}\uFEFF]/u.test(email) && email.lastIndexOf('@') > 0 && email.lastIndexOf('@') < email.length - 1;
for (const n of accounts.emailNormalization) {
  const label = `account email ${JSON.stringify(n.input)}`;
  check(`${label}: normalized`, normalizeEmail(n.input) === n.email);
  check(`${label}: normalized form is stable`, normalizeEmail(n.email) === n.email);
  check(`${label}: validity`, validEmail(n.email) === (n.valid !== false));
}
for (const n of accounts.passwordNormalization) {
  const label = `account password ${JSON.stringify(n.input)}`;
  check(`${label}: validity`, assigned(n.input) === (n.valid !== false));
  if (n.valid !== false) check(`${label}: NFC bytes`, hex(Buffer.from(n.input.normalize('NFC'), 'utf8')) === n.nfcHex);
}
for (const v of accounts.cases) {
  const label = `account ${v.name}`;
  const email = normalizeEmail(v.emailInput);
  check(`${label}: normalized email`, email === v.email);
  const password = Buffer.from(v.passwordInput.normalize('NFC'), 'utf8');
  check(`${label}: NFC password`, hex(password) === v.passwordNfcHex);
  const salt = Buffer.from(`bitsocial-account-v1:${email}`, 'utf8');
  check(`${label}: salt`, hex(salt) === v.saltHex);
  if (typeof crypto.argon2Sync === 'function') {
    const { memoryKiB, iterations, parallelism, tagLength } = accounts.argon2id;
    const master = crypto.argon2Sync('argon2id', { message: password, nonce: salt, memory: memoryKiB, passes: iterations, parallelism, tagLength });
    check(`${label}: Argon2id master key`, hex(master) === v.masterKeyHex);
  } else argon2Skipped = true;
  const master = fromHex(v.masterKeyHex);
  const hkdf = (info) => Buffer.from(crypto.hkdfSync('sha256', master, Buffer.alloc(32), Buffer.from(info, 'utf8'), 32));
  const authSecret = hkdf('bitsocial-account-v1:auth');
  const wrapKey = hkdf('bitsocial-account-v1:key-wrap');
  check(`${label}: authSecret`, authSecret.toString('base64url') === v.authSecret);
  check(`${label}: wrap key`, hex(wrapKey) === v.wrapKeyHex);
  const seed = Buffer.from(v.accountPrivateKey, 'base64');
  check(`${label}: account key encoding`, seed.length === 32 && unpadded(v.accountPrivateKey) && unpadded(v.accountPublicKey));
  const pub = ed25519PublicKey(seed);
  check(`${label}: account public key`, pub.toString('base64').replace(/=+$/, '') === v.accountPublicKey);
  check(`${label}: account address`, base58btc(peerIdBytes(pub)) === v.accountAddress);
  const { encryptedKey } = v;
  check(`${label}: encryptedKey members`, JSON.stringify(Object.keys(encryptedKey).sort()) === '["ciphertext","iv","v"]' && encryptedKey.v === 1);
  const iv = Buffer.from(encryptedKey.iv, 'base64url');
  check(`${label}: iv`, hex(iv) === v.ivHex);
  const cipher = crypto.createCipheriv('aes-256-gcm', wrapKey, iv);
  const sealed = Buffer.concat([cipher.update(seed), cipher.final(), cipher.getAuthTag()]);
  check(`${label}: ciphertext`, sealed.toString('base64url') === encryptedKey.ciphertext);
  const open = (key, data) => {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(data.subarray(-16));
      return Buffer.concat([decipher.update(data.subarray(0, -16)), decipher.final()]);
    } catch {
      return undefined;
    }
  };
  check(`${label}: decrypts to the account key`, open(wrapKey, sealed)?.equals(seed) === true);
  const tampered = Buffer.from(sealed);
  tampered[0] ^= 1;
  check(`${label}: tampered ciphertext rejected`, open(wrapKey, tampered) === undefined);
  check(`${label}: other wrap key rejected`, open(hkdf('bitsocial-account-v1:auth'), sealed) === undefined);
  const p = v.keyProof;
  const message = `bitsocial-account-v1\naction: ${p.action}\nservice: ${p.service}\nchallenge: ${p.challenge}`;
  check(`${label}: key proof message`, message === p.message);
  check(`${label}: key proof public key`, p.publicKey === v.accountPublicKey && unpadded(p.signature));
  const signature = Buffer.from(p.signature, 'base64');
  check(`${label}: key proof signature`, ed25519Verify(Buffer.from(message, 'utf8'), signature, pub));
  check(`${label}: key proof bound to its action`, !ed25519Verify(Buffer.from(message.replace(`action: ${p.action}`, 'action: delete'), 'utf8'), signature, pub));
  check(`${label}: key proof bound to its service`, !ed25519Verify(Buffer.from(message.replace(p.service, 'https://other.example'), 'utf8'), signature, pub));
}
if (argon2Skipped) console.warn(`Skipped the BSIP-26 Argon2id checks: Node ${process.version} has no crypto.argon2Sync (Node 24.7 or later).`);

if (failures.length) {
  console.error(`${failures.length} of ${checks} vector checks failed:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(`All ${checks} vector checks passed.`);
