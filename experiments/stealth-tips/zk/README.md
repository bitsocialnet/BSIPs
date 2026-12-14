# Can a reader verify a tip and its fee without their transaction IDs?

**Yes, in a fixed local batch.** The sender publishes a 9,984-byte receipt. A reader
with the same public chain history can check that two distinct payments went to the
right recipients for the same comment. The reader never receives the sender's salts,
ephemeral secret, selected transaction IDs or Merkle paths.

**An observer can still identify both payments from timing.** The test token batch
contains four possible tips and four possible fees. If an observer also knows which
of four two-block intervals contained the payments, only one pair fits. The proof
hides the choice within each list. It cannot create other plausible payments.

This is an optional extension of the [stealth tipping experiment](../) for
[BSIPs #88](https://github.com/bitsocialnet/BSIPs/issues/88). It uses synthetic keys,
a local EVM and ERC-5564 scheme 1. No BSIP or client implements this receipt.
**Unaudited. Use test data only.**

## Run it

Put [Nargo 1.0.0](https://github.com/noir-lang/noir/releases/tag/v1.0.0) and
[Barretenberg bb 6.0.0](https://github.com/AztecProtocol/aztec-packages/releases/tag/v6.0.0)
on `PATH`. From the repository root with Node 22.13+ and Corepack, run

```sh
cd experiments/stealth-tips
corepack yarn install --immutable --mode=skip-build
corepack yarn test
corepack yarn test:zk
```

The first proof run needs network access for [Noir dependencies](./Nargo.toml) and
the public reference string cached by bb. No RPC endpoint, wallet or funds are needed.
[The driver](./demo.mjs) compiles the circuit, derives a verification key before any
witness exists, generates five proofs and runs a separate reader process. It removes
its temporary workspace on exit. Keep the witness and `Prover.toml` private.

## What the reader verifies

1. **Rebuild the payment lists.** [The reader](./reader.mjs) replays 14 signed
   transactions in a fresh [EthereumJS VM](../local-chain.mjs) and checks the final
   block hash against a checkpoint. Each batch has two deployments, four announcements,
   four tips and four fees. [The filter](./statement.mjs) checks the chain, sender,
   successful execution, asset, exact amounts and fee recipient. It requires an
   announcement from the configured contract for each tip destination and matching
   `Transfer` logs for the test token. The sender never supplies a candidate list.
2. **Recompute two roots.** The reader sorts each list by transaction hash. A fee
   row contains the hash and the [salted commitment](../#what-is-bound-to-the-comment).
   A tip row adds the destination, compressed announcement key and view tag. Each
   four-leaf tree uses Keccak-256 with a zero byte before a row and a one byte
   before two child digests.
3. **Verify the proof.** [The circuit](./src/main.nr) checks two private membership
   paths and distinct transaction hashes. It opens both commitments to the same
   public 46-byte parent CID with different roles. Using the private ephemeral
   scalar and the author's public keys, it recomputes the announcement key, ECDH
   point, view tag and one-time Ethereum address. [The verifier](./backend.mjs)
   supplies the chain ID, CID, spending and viewing keys, and both roots locally.
   It runs native UltraHonk verification with the ZK-enabled `-t evm` target.
4. **Check for reuse.** The receipt contains two 32-byte public markers (nullifiers)
   followed by a 9,920-byte proof. Each marker is derived inside the circuit as

   ```text
   Keccak256(UTF8("bsips/88/reuse/") || uint64_be(chainId) || txHash || salt)
   ```

   The on-chain commitment fixes the salt. Each transfer needs its own secret,
   random 32-byte salt, since a marker made from a public transaction hash alone
   would identify the payment. The marker stays the same if the batch changes.
   After verifying the proof, the reader records both markers together only if
   both are fresh.

## Results and limits

- **Native coin and test token.** Both receipts verified. In a sample Apple silicon
  run, witness generation took about 2 seconds per proof, proving about 1.6 seconds
  and verification about 10 ms. Replaying and indexing the 14 transactions took
  another 62–72 ms per batch. These are local CLI measurements with cached dependencies.
  They exclude compilation, key generation, process startup for the reader, contract
  compilation and network access. Receipt size excludes public context and chain data.
- **False claims.** The checks reject wrong salts, paths, ephemeral and spending
  keys, altered public inputs, mismatched proofs, wrong amounts and an incomplete
  chain history against the expected checkpoint.
- **Replays.** Two valid proofs can share one fee or one tip. A reader that sees
  both detects the conflict. A fresh reader accepts either first. A deployment
  would need shared rules for history, ordering, reorgs and conflicting receipts.
- **Trust.** The harness supplies a checkpoint and public context separately from
  the receipt. A real client must authenticate the chain view, payment policy,
  sender and author keys itself. Checking a prover-supplied checkpoint would allow
  a fabricated chain. The circuit proves membership in the locally computed sets.
  It does not verify Ethereum consensus or execute the EVM.
- **Privacy.** The [fixture](./fixture.mjs) deliberately supplies four matching
  payments of each kind from one public sender. It randomizes the order and groups
  token payments in pairs for the timing test. Sparse activity, unusual amounts,
  correlated spending or a leaked salt can identify payments. The sender and
  recipient can recognize the tip. This test gives no estimate of real anonymity.

The fixed batch size, direct transfers, one 2.5% fee and scheme 1 keep the test small.
It excludes hybrid ML-KEM derivation, arbitrary ERC-20 behavior, production indexing
and a wallet integration. The next useful measurement is how many plausible pairs
survive the public sender, amount and timing constraints in a realistic workload.
