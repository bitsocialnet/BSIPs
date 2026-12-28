# BSIP assets

Auxiliary files for individual BSIPs live here, one folder per BSIP:

```text
assets/bsip-<n>/<file>
```

Reference them from a BSIP with a relative link, for example
`![diagram](../assets/bsip-1/diagram.svg)`.

Prefer inlining examples and test vectors directly in a BSIP. Use this folder only when content is
too large to inline, such as images, diagrams, or extensive test-vector files.

## Inspect a JSON signature

[inspect-signature.mjs](./inspect-signature.mjs) checks the signing rules in
[BSIP-2](../BSIPS/bsip-2.md#signatures) independently of the SDK and the
[built-in vector verifier](./verify-vectors.mjs). It uses `cborg` to encode the signed fields and
`@noble/curves` to verify Ed25519 signatures. It reads one UTF-8 JSON object from standard input
and makes no network requests.

From the repository root with Node 24 and the locked dependencies installed, try a vote, then a
stored comment.

```sh
node -p "JSON.stringify(require('./assets/bsip-2/signature-vectors.json').vectors.find(v => v.name === 'vote').object)" | node assets/inspect-signature.mjs
node -p "JSON.stringify(require('./assets/bsip-2/cid-vectors.json').vectors.find(v => v.name === 'post-comment-ipfs').record)" | node assets/inspect-signature.mjs --comment-record
```

By default, every top-level field other than `signature` must be listed. Use `--comment-record`
only for a stored comment. It requires a depth and allows unsigned community fields and unknown
extensions. Never infer the record kind from an untrusted sender.

On success the output gives the signing public key and the names of fields outside the signed
bytes. These include listed top-level nulls. A failed check returns an error and exits with code 1.
Run `yarn verify:signatures` to check the examples.

This diagnostic checks one signature at a time. It does not validate the full record schema,
CIDs, nested signatures, signer authority, replay rules or names. A list with a duplicate entry
can have a correct signature and still be invalid. The input should have unique JSON keys.
Challenge envelopes use CBOR byte strings and are outside this check.
