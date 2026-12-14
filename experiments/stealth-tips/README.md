# Can a community verify a stealth tip?

**Yes, if the tipper privately gives the community enough information to check the payment.**
A reader still cannot independently verify a hidden payment from the public tip record alone.
This experiment for [BSIPs #88](https://github.com/bitsocialnet/BSIPs/issues/88) shows where
those two guarantees diverge.

The tests mine signed transactions in an in-memory EthereumJS chain, recover the recipient's
one-time key from an announcement and spend the funds. The experiment changes no BSIP or
client. **Use test keys only.** This is unaudited research code.

## Run it

Use Node 22.13+ and Yarn 4.17.1 with Corepack. From a fresh checkout of this branch:

```sh
cd experiments/stealth-tips
corepack yarn install --immutable --mode=skip-build
corepack yarn test
```

Installation downloads the locked dependencies. The tests run offline. There is no wallet,
RPC endpoint, external Solidity compiler or live payment to configure. Run
`node --test chain.test.mjs` for the payment cases alone.

## What to look for

| Question | Result in this experiment |
| --- | --- |
| Can the recipient spend a tip? | Yes, for both native coin and the test token under both schemes. The token recipient needs a separate gas top-up. |
| Does an announcement prove payment? | No. The node rejects an announcement with no payment, a reverted transfer and a successful transfer to the wrong address. |
| Can a reader find payments for a public comment? | With the [v1 suffix](../../BSIPS/bsip-24.md#the-parent-binding), the CID matches all 50 target transfers and none of the 50 controls. Independent salts produce 100 distinct commitments. |
| Does that make the recipient anonymous? | No. Matching sender, amount and minute leaves one candidate in one test window and two in another. These are constructed examples, not real-world anonymity estimates. |
| Does a fresh ephemeral key prevent duplicate credit? | Two tips with fresh keys can reuse a fee. A node with a history of both tip and fee hashes catches that reuse. A fresh node without that history accepts it. |
| Does revealing the hybrid shared secret suffice? | It reproduces the address and tag even if the ciphertext changes. Recomputing the announcement from the original randomness detects the change. |

## Follow a payment

1. **Sender.** Generate one ephemeral secp256k1 key per payment. For hybrid payments,
   also draw fresh ML-KEM-768 randomness. Derive the one-time destination from the
   author's public meta-address. Submit an announcement and separate fee and tip
   transactions. These three operations are not atomic.
2. **Community.** Privately receive the three transaction hashes, two salts, the
   one-time ephemeral secret and, for scheme 3, the encapsulation randomness.
   [The verifier](./verifier.mjs) uses its own chain index. It checks the sender,
   chain, execution status, announcer, full announcement, payment destinations,
   amounts and comment bindings. Token transfers also require matching `Transfer`
   logs. The node records both payment hashes only after every check passes.
3. **Recipient.** Use just the public event and the recipient's keys to recover the
   spending scalar. The [chain tests](./chain.test.mjs) sign and execute a second
   transfer from that address. The recipient never uses the sender's private opening.
4. **Observer.** The chain exposes the sender, amounts, timing and destinations. The
   experiment omits public transaction hashes and destinations from the displayed tip.
   Publishing the [v1 record](../../BSIPS/bsip-24.md#the-tip-record) would restore a direct link.
   Funding a token recipient for gas also creates a visible link.

### What is bound to the comment?

Each fee and tip carries its own 32-byte commitment in place of the v1 suffix.

```text
keccak256(UTF8("bsips/88/parent/") || ASCII(role) || salt || UTF8(parentCid))
```

The role is `tip` or `fee`. Each transfer uses an independent random 32-byte salt. Repeating
a single commitment across both transfers would link them even if the CID stayed hidden.
The input is the commitment alone for a native transfer and `transfer` calldata followed
by the commitment for the test token. This format is incompatible with `tipping/v1`.

### Which cryptographic conventions are tested?

- [ERC-5564](https://eips.ethereum.org/EIPS/eip-5564) scheme 1 uses Keccak-256 over the full
  33-byte compressed shared point here. The [simulation](./simulation.test.mjs) includes
  a fixed example with toy scalars 1, 2 and 3, plus 100 randomized round trips per scheme.
- [Draft ERC-8441](https://eips.ethereum.org/EIPS/eip-8441) scheme 3 combines the ECDH
  x-coordinate and an ML-KEM-768 secret. The [fixture](./erc-8441.json) combines public
  [vectors V3-06, V3-08 and V3-16](https://github.com/ethereum/ERCs/blob/master/assets/erc-8441/vectors/section-2.json)
  to check the address and tag. Replaying encapsulation with disclosed randomness is an
  experimental verification method specific to this model. Spending still uses secp256k1.

## Trust and scope

The [local chain](./local-chain.mjs) uses chain ID 31337, Cancun rules, generated accounts
and [two small fixtures](./Fixtures.sol). The token implements only the transfer behavior
needed here. Gas figures in the output describe this setup and vary with calldata.
The model fixes one direct tip and one separate 2.5% fee in the same asset.

The verifier assumes authenticated author keys, a trusted local chain view, a private
channel to the community and a known fee policy. The community can link the payments.
There is no key registry, wallet proof validation, finality handling, durable replay
database or zero-knowledge proof. This is not a proposal to deploy either fixture.

**Open question.** How can an independent reader check a successful transfer and its fees,
their binding to the comment and their non-reuse without seeing which transactions they
were? Proving that an announcement exists would leave the unpaid case above unresolved.
