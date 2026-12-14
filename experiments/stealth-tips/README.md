# Stealth tips experiment for [BSIPs #88](https://github.com/bitsocialnet/BSIPs/issues/88)

An offline model using throwaway keys. It changes no BSIP, wallet or client. Never fund the
test addresses. The experiment has its own Yarn project to keep the site dependencies unchanged.

From this directory, with Node 22 or newer and Yarn 4.17.1, run

```sh
yarn install --immutable --mode=skip-build
yarn test
```

## What each party learns

- **Recipient.** The recipient derives a one-time spending key from its own secrets and a
  public announcement and checks that it controls the destination. The sender's opening
  is unnecessary for this step.
- **Community node.** The node can reproduce the destination and announcement with the
  public meta-address and the tipper's one-time secret. For [ERC-5564](https://eips.ethereum.org/EIPS/eip-5564)
  scheme 1 the model uses a compressed shared point as in [Ephemeral](https://github.com/siriusthemaster/stealth-receive/blob/main/src/meta.ts).
  For [draft ERC-8441](https://eips.ethereum.org/EIPS/eip-8441) scheme 3 it also needs the
  32-byte ML-KEM encapsulation randomness in this model. Replaying encapsulation with
  disclosed randomness is an experiment specific to this verifier. The ERC defines no
  such node protocol. Both openings let the node link payments and must stay private.
- **Public observer.** With a known comment CID, anyone can reproduce the
  [v1 suffix](../../BSIPS/bsip-24.md#the-parent-binding). The test finds all 50 payments
  for that CID among 100. Giving each transfer a fresh secret 32-byte salt removes the
  repeated binding. A unique public sender, amount and time can still single out the
  transfer. The two time windows in the test illustrate unique and ambiguous matches.
  They give no estimate of how often real payments could be linked.

## What remains open

The experiment assumes an authenticated meta-address, trusted transaction inputs and a
private path to the node. A local set prevents the same node from crediting the same tip or
fee twice. There is no chain lookup, persistent state, gas handling or wallet integration.
Without a public receipt or a further proof, an independent client cannot check the hidden
transaction or detect a dishonest node reusing it. Publishing the v1 receipt would reveal
the destination directly. Scheme 3 still uses secp256k1 for spending.

The [fixture](./erc-8441.json) combines public inputs and expected values from the
[ERC-8441 test vectors](https://github.com/ethereum/ERCs/blob/master/assets/erc-8441/vectors/section-2.json)
V3-06, V3-08 and V3-16. The tests check the resulting address and view tag, not full ERC conformance.
