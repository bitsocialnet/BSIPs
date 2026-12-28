import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { inspectSignature } from './signature.mjs';

const read = (file) => JSON.parse(readFileSync(new URL(file + '.json', import.meta.url), 'utf8'));
const signatures = read('./bsip-2/signature-vectors').vectors.filter((v) => v.object);
const vote = signatures.find((v) => v.name === 'vote').object;
const expected = {
  'vote-with-unsigned-extra-field': 'coverage',
  'post-comment-ipfs-with-unsigned-signable-field': 'coverage',
  'community-record-with-unsigned-posts': 'coverage',
  'vote-signed-field-altered': 'signature',
  'post-signed-field-altered': 'signature',
  'null-in-signed-property-signed-as-cbor-null': 'signature',
  'comment-update-with-padded-base64': 'encoding',
};
const check = (name, record, error, mode) => {
  test(name, () => {
    const copy = structuredClone(record);
    const result = inspectSignature(record, mode);
    assert.equal(result.error, error);
    if (!error) assert.equal(result.publicKey, record.signature.publicKey);
    assert.deepEqual(record, copy);
  });
};

for (const { name, object } of signatures) {
  check('BSIP-2 ' + name, object, expected[name], name.startsWith('post-comment-ipfs-') ? 'comment-record' : 'strict');
}
for (const v of read('./bsip-2/cid-vectors').vectors) {
  check('BSIP-2 stored ' + v.name, v.record, undefined, v.name.endsWith('-ipfs') ? 'comment-record' : 'strict');
}
for (const n of [7, 8, 9, 15]) {
  const file = n === 15 ? 'list' : 'publication';
  for (const v of read(`./bsip-${n}/${file}-vectors`).vectors) {
    check(`BSIP-${n} ${v.name}`, v.object, !v.allFieldsSigned ? 'coverage' : !v.signatureValid ? 'signature' : undefined);
  }
}
for (const [name, { object }] of Object.entries(read('./bsip-11/chain-vectors').records)) {
  check('BSIP-11 ' + name, object, name === 'changed-title' ? 'signature' : name === 'unsigned-anchor' ? 'coverage' : undefined);
}
for (const n of [5, 12]) {
  for (const { name, object, error } of read(`./bsip-${n}/nested-vectors`).vectors) {
    // The outer signature can hold even when the embedded signature fails.
    check(`BSIP-${n} outer ${name}`, object);
    const embedded = n === 5 ? object.edit : object.crosspost.comment;
    check(`BSIP-${n} embedded ${name}`, embedded, ['coverage', 'signature'].includes(error) ? error : undefined,
      n === 5 ? 'strict' : 'comment-record');
  }
}

test('check a new key and a fixed CBOR message without fixture keys', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const bytes = Buffer.from('a1616101', 'hex'); // One pair, the string "a" mapped to the integer 1.
  const key = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64').replace(/=+$/, '');
  const signature = sign(null, bytes, privateKey).toString('base64').replace(/=+$/, '');
  const sample = { a: 1, signature: { type: 'ed25519', signedPropertyNames: ['a'], publicKey: key, signature } };
  assert.deepEqual(inspectSignature(sample), { publicKey: key, unsigned: [] });
  assert.equal(inspectSignature({ ...sample, a: 2 }).error, 'signature');
});

test('show exactly what the author did not sign, including a listed null', () => {
  const comment = signatures.find((v) => v.name === 'post-comment-ipfs-with-unknown-unsigned-field').object;
  assert.equal(inspectSignature(comment).error, 'coverage');
  assert.deepEqual(inspectSignature(comment, 'comment-record').unsigned, ['depth', 'previousCid', 'extraField']);
  const withNull = signatures.find((v) => v.name === 'null-in-signed-property-treated-as-absent').object;
  assert.deepEqual(inspectSignature(withNull).unsigned, ['nsfw']);
});

test('reject malformed signatures and modes, skip listed but absent properties', () => {
  for (const input of [null, 1, [], {}, { signature: null }]) assert.ok(inspectSignature(input).error);
  assert.ok(inspectSignature(vote, 'unknown').error);
  assert.equal(inspectSignature(vote, 'comment-record').error, 'record');
  const names = vote.signature.signedPropertyNames;
  const withSignature = (fields) => ({ ...vote, signature: { ...vote.signature, ...fields } });
  for (const fields of [
    { type: 'other' }, { publicKey: '' }, { signature: '' }, { signedPropertyNames: 'vote' },
    { signedPropertyNames: [...names, 'signature'] }, { signedPropertyNames: [...names, 1] },
  ]) assert.ok(inspectSignature(withSignature(fields)).error);
  const absent = withSignature({ signedPropertyNames: [...names, 'futureField', 'toString'] });
  assert.equal(inspectSignature(absent).publicKey, vote.signature.publicKey);
});

test('read a single record from stdin without printing its payload', () => {
  const cli = fileURLToPath(new URL('./inspect-signature.mjs', import.meta.url));
  const run = (input, ...args) => spawnSync(process.execPath, [cli, ...args], { input, encoding: 'utf8' });
  const result = run(JSON.stringify(vote));
  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout), { publicKey: vote.signature.publicKey, unsigned: [] });
  const post = JSON.stringify(read('./bsip-2/cid-vectors').vectors[0].record);
  assert.equal(run(post).status, 1);
  assert.equal(run(post, '--comment-record').status, 0);
  assert.equal(run(JSON.stringify({ ...vote, vote: 2 })).status, 1);
  const invalid = run('not json');
  assert.equal(invalid.status, 1);
  assert.deepEqual(JSON.parse(invalid.stdout), { error: 'input' });
  assert.equal(run(Buffer.from([0xff])).status, 1);
  assert.equal(run(JSON.stringify(vote), '--typo').status, 2);
});
