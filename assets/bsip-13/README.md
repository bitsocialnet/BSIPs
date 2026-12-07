# BSIP-13 seed list

The names the interim `.bso` registry registers at launch, and the script that builds them, as
[BSIP-13](../../BSIPS/bsip-13.md#seed-list) requires.

| File | What it is |
| --- | --- |
| `build-seed-list.mjs` | Builds the seed list at snapshot block `S`. |
| `ens-v2.mjs` | The builder's ENSv2 reader, with its tests in `ens-v2.test.mjs` and `ens-v2.fork.test.mjs` ([Tests](#tests)). |
| `reserved.json` | Reserved names (rule 3). The builder fails if it differs from the table in BSIP-13. |
| `supplied-names.json` | Supplied names: `lists`, from the maintainers' community lists, and `owners`, names that owners sent in. |
| `collect-list-names.mjs` | Refreshes `lists` from a checkout of [bitsocialnet/lists](https://github.com/bitsocialnet/lists). |
| `seed-list.json` | Output: the snapshot block, every entry in seeding order (parents first), the candidates not seeded and why, and any event nodes that could not be mapped to a name. |
| `seed-tree.json` | Output once every owner address is known: the OpenZeppelin `StandardMerkleTree` dump. Its root is `SEED_ROOT`, and it gives the proof for every entry. |

## Build and check

```bash
yarn install
RPC_URL=<mainnet RPC> node assets/bsip-13/build-seed-list.mjs --block <S>
RPC_URL=<mainnet RPC> node assets/bsip-13/build-seed-list.mjs --check
```

Without `--block`, `S` is the latest finalized block. `--check` rebuilds at the block recorded in
`seed-list.json` and fails if either output file differs, so anyone can confirm the published list
and root.

The RPC must serve archive state at `S` and `eth_getLogs` with topic filters over the whole chain.
Ranges it refuses are split until it accepts them. On 2026-11-18,
`https://gateway.tenderly.co/public/mainnet` served both, and a build took about 20 seconds. Most other
public endpoints cap log ranges or refuse archive reads.

To refresh the community-list names, run `node assets/bsip-13/collect-list-names.mjs <path to lists>`
on a clean checkout. To add a name an owner sent, add `{ "name": "x.bso" }` to `owners` in
`supplied-names.json` and rebuild.

## Final list

`seed-list.json` and `seed-tree.json` in this directory are the final seed list, at snapshot block
`S` = 26526547 (2026-11-30 07:18:47 UTC).

- It has 138 entries: 94 names in use, 1 ancestor and 43 reserved names. It has no unmapped nodes
  and no candidate that needs manual review.
- `SEED_ROOT` is `0xab167d09136f4ee8dc77c5005235e879e63173d069baf7b48ebdbd8ff3040bee` and
  `SEED_COUNT` is 138.
- The entries, and so the root, are the same as in the preliminary list's last revision: no name
  came into use, changed holder or changed its record between the two blocks.

### Deployment and the comparison at the opening

The registry was deployed with this list on 2026-11-30 at
[`0x85085e9074542F7608D6B54F1151448f0f54b011`](https://etherscan.io/address/0x85085e9074542F7608D6B54F1151448f0f54b011#code).
All 138 entries were seeded in blocks 26527639 to 26527641, and public registration opened at
2026-11-30 11:57:59 UTC.

BSIP-13 requires the maintainers to compare every seeded record with the name's current ENS
`bitsocial` record at the opening and to publish the names whose records differ.

- Compared at block 26527946 (2026-11-30 11:59:11 UTC), the first minutes after the opening: **no
  seeded record differs** from the ENS record, and no name's ENS holder differs from its seeded
  owner.
- Method: the builder was run at that block (`--block 26527946`) and its entries compared with the
  final list's. It produced the same 138 entries and the same `SEED_ROOT`.
- From the deployment on, the builder reports 94 more `TextChanged` events and lists their nodes as
  unmapped. They are the registry's own events for the seeded `.bso` names, which use ENS's event
  signature. They are not `.eth` names and change no entry.

### Preliminary list and announcement

BSIP-13 requires the maintainers to publish and announce a preliminary seed list before the final
one, and to leave owners time to supply missing names.

- The preliminary list was built at block 26444681 (2026-11-18). It had no unmapped nodes.
- It was announced on 2026-11-26: <https://x.com/bitsocialnet/status/2125992727858823664>. The
  announcement said the final snapshot would be taken no earlier than 2026-11-29.
- The announced list had 119 entries. On 2026-11-26, after the announcement, 19 reserved names were
  added, which changed no name in use: the list has had 138 entries since.
- No owner supplied a name: `owners` in `supplied-names.json` is empty.

## How names are found

Candidates are every node with a `TextChanged` event for the key `bitsocial`, from any contract, up
to `S`, and every supplied name. An event gives a node, not a name. The builder maps a node through
the supplied names and their ancestors, NameWrapper's `NameWrapped` events, the `NewOwner` and
registrar `Transfer` events in the transaction that set the record, `NewOwner` events under every
known name and under every `.eth` name the node's owner holds, and any event that carries a label's
plaintext with its labelhash as the first indexed topic. A node it cannot map is listed in
`unmappedNodes`, with its labelhash and parent when they are known.

## How names are confirmed at `S`

A candidate must be an ENSIP-15 normalized `.eth` name.

- **ENSv1 names** are read from the ENS registry, BaseRegistrar and NameWrapper. A second-level name
  is registered until 90 days after its expiry. Its holder is its registrant, or the holder of the
  wrapped name. A subname's holder is its registry owner, or the holder of the wrapped name.
- **ENSv2 names**, under a second-level name that was migrated or that ENSv1 does not hold, are
  read by walking the ENSv2 registries from the ETH registry
  `0xf60aba43E1f7F3DAB1186Ff03B561401C9Df85E2`. A name counts as registered while its registry
  reports `REGISTERED`, and its holder is that registry's owner. ENSv2 stops resolving a name at its
  expiry, and its grace period only allows renewal. A second-level name was migrated when the
  migration Graveyard `0xDa021A2C1C2F99574D861Ef8c6fA745851BEB7F6` is its ENSv1 registry owner or
  holds its wrapped name: a locked name stays wrapped when it migrates, so NameWrapper remains its
  registry owner.

The record is read from the name's own resolver with `text`, or with ENSIP-10 `resolve` for a
resolver that answers only that way, with offchain lookups disabled. It is then compared with the
Universal Resolver that BSIP-10 clients use. A name with no resolver of its own, an offchain record,
or a disagreement is not seeded. The last two are marked "needs manual review".

## Tests

The ENSv2 reader is in `ens-v2.mjs`, apart from the builder, so that it can be tested:

```sh
yarn test:seed-builder
```

`ens-v2.test.mjs` uses a stubbed client and runs in CI. `ens-v2.fork.test.mjs` reads the deployed
ENSv2 contracts on a local fork of mainnet and moves the fork's clock past `bitsocial.eth`'s expiry,
to show that `blog.bitsocial.eth` then stops counting as registered although its own registry still
reports it registered. It is skipped unless `ANVIL_RPC_URL` is set:

```sh
anvil --fork-url <mainnet RPC> --port 18547
ANVIL_RPC_URL=http://127.0.0.1:18547 node --test assets/bsip-13/ens-v2.fork.test.mjs
```

## Leaves

Each entry is `[label, parent, owner, record]`, encoded as `["string", "uint256", "address",
"string"]`. `parent` is `0` for a top-level name, and otherwise the decimal `uint256(namehash(p))` of
the parent's `.bso` name. The leaf hash is OpenZeppelin's standard
`keccak256(bytes.concat(keccak256(abi.encode(label, parent, owner, record))))`, which `seed` checks
with `MerkleProof.verify` against `SEED_ROOT`. Seed entries in the order `seed-list.json` lists
them, so that every parent is registered before its subdomains.
