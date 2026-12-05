---
bsip: 24
title: Tipping (tipping/v1)
description: How a community verifies a wallet-to-wallet tip attached to a reply, and how clients pay, check and display it.
author: Rinse (@Rinse12), Tommaso Casaburi (@tomcasaburi)
discussions-to: https://github.com/bitsocialnet/BSIPs/issues/70
status: Draft
type: Standards Track
category: Application
created: 2026-12-01
requires: 2, 3, 4, 5, 10, 22
---

## Abstract

An author tips another author by sending a token straight to the other author's wallet and then
replying to the comment being tipped. The reply is published with the hash of the transaction as a
challenge pre-answer. The community reads the transaction from the chain and, when it is a transfer
between the two authors' proven wallets that names the tipped comment, accepts the reply and writes a
**tip record** into the reply's comment update.

This BSIP specifies that arrangement as a contract named `tipping/v1`: the options a community
publishes to say which tokens it accepts and which fees a tip owes, the claim a client sends, the
rules a community applies to it, the record it writes, and what a client does to offer a tip, pay it,
check it and display it. There is no tipping contract on any chain and no chain of its own. A payment
is a native coin send, an ERC-20 transfer or an ERC-721 transfer on an existing EVM chain, with a
65-byte suffix that names the tipped comment.

This BSIP defines `tipping/v1` only. A later version is a different contract and is specified in its
own BSIP.

## Motivation

A community can run any challenge it likes ([BSIP-3](./bsip-3.md#anti-spam-configuration)), and a
challenge can add fields to a comment update ([BSIP-5](./bsip-5.md#fields)). That is enough to build
tipping, and one implementation exists. But tipping takes two programs written by different people:
the community's challenge, and the client that builds the payment and shows the result. Without a
shared specification:

- **A client cannot tell that a community accepts tips.** The community record does not name the
  challenge implementation behind an entry of `challenges`. Only the options the owner chose to
  publish are visible, so the signal has to be an agreed option key.
- **A payment built by one client fails in another community.** The transaction must end with exact
  bytes, be sent by a particular account and move a token between particular wallets. A client that
  guesses any of these sends money that the community will not recognize as a tip.
- **A client cannot tell a real tip from an invented one.** The tip record is written by the
  community. A client that shows it without knowing what was checked, and what it can check itself,
  shows whatever the community wrote.
- **Totals disagree.** Two clients that sum tips by different rules show different numbers for the
  same comment.

## Specification

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT",
"RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as
described in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) and
[RFC 8174](https://www.rfc-editor.org/rfc/rfc8174).

### Terminology

- **Tipping challenge** — the entry of a community's `challenges` array
  ([BSIP-3](./bsip-3.md#anti-spam-configuration)) that implements this contract.
- **Tip reply** — a reply published with a tip claim.
- **Parent comment** — the comment the tip reply replies to, named by its `parentCid`. It is the
  comment being tipped.
- **Tipper** — the author of the tip reply.
- **Recipient** — the author of the parent comment.
- **Tip claim** — what the tipper's client sends with the tip reply to name the payment.
- **Tip record** — the `tip` field a community writes into the comment update of a tip reply it
  accepted.
- **Proven wallet** — an address an author has proven under [BSIP-22](./bsip-22.md). See
  [Proven wallets](#proven-wallets).
- **Fee** — a payment a token entry requires on top of a tip, to an address the entry names. See
  [Fees](#fees).
- **Fee recipient** — the address a fee is paid to.
- **Burn address** — one of the two addresses in [Burn addresses](#burn-addresses).
- **Chain ID** — the EIP-155 chain ID of an EVM chain, as a number.
- **Smallest unit** — the unit in which a token contract counts balances, for example wei for ETH.

### Addresses

An address is `0x` followed by 40 hexadecimal digits, never a name. An address written in an object
this BSIP defines (the token list, the tip claim, the tip record) that has letters in both cases MUST
carry a valid [EIP-55](https://eips.ethereum.org/EIPS/eip-55) checksum. All lowercase is valid.

The `address` of an `author.wallets` entry is not such an address. It is read as
[BSIP-22](./bsip-22.md#verification) defines it, which accepts any letter case, and a wallet that is
valid there is a proven wallet here whatever case its entry is written in. An implementation brings
it to one form before it compares it, pays it or writes it to a tip record.

Addresses are compared without regard to letter case everywhere in this BSIP. Several objects in
this BSIP are keyed by an address. An implementation MUST bring a key to one form, for example
lowercase, before it looks the key up or compares it, whatever form the key was written in. Two keys
of one object that are the same address in different forms make that object invalid.

### Identifying the contract

A community that accepts tips publishes these `publicOptions` on its tipping challenge. Option values
are strings ([BSIP-3](./bsip-3.md#anti-spam-configuration)) that hold JSON text.

| Public option | Required | Value |
| --- | --- | --- |
| `tipping/v1/tokens` | yes | JSON text of the [token list](#the-token-list) |
| `tipping/v1/minConfirmations` | no | JSON text of an object from chain ID to the [confirmations](#confirmations) a claimed transaction needs |

The key `tipping/v1/tokens` is what identifies the contract. A community MUST NOT publish it on a
challenge that does not apply the rules of this BSIP. The descriptor's other members, including
`type` and `description`, say nothing about tipping, and a client MUST NOT use them, or any name of an
implementation, to decide whether a community accepts tips.

The tipping challenge of a community is the first entry of `challenges`, in array order, whose
`publicOptions` has the key `tipping/v1/tokens`. A community SHOULD NOT configure more than one. When
the value of that key is not a valid token list, the community accepts no tips, and a client MUST NOT
treat the community as broken for it.

A community that requires more than one confirmation on any chain MUST publish
`tipping/v1/minConfirmations`, so that a client knows how long to wait.

A community MUST NOT configure `exclude` on its tipping challenge. A challenge does not run for an
author its `exclude` matches ([BSIP-3](./bsip-3.md#anti-spam-configuration)), so such an author's tip
would be paid and never recorded, and the tipping challenge prompts nobody, so there is nothing to be
excused from.

A community MUST NOT name its tipping challenge in the `challenges` of an `exclude` item of another
challenge. Such an item excuses an author from that challenge when the challenges it names have
succeeded, and the tipping challenge succeeds for every publication that carries no claim. The item
would therefore excuse everyone who does not tip, and the other challenge would stop running.

A community MUST NOT publish the RPC endpoints it reads chains from. They often contain an API key.

### The token list

`tipping/v1/tokens` is a JSON array of at most 64 entries. Each entry is an object with these members
and no others:

| Member | Required | Meaning |
| --- | --- | --- |
| `chainId` | yes | The chain ID, as a JSON number that is a positive integer of at most 9007199254740991 (2^53 − 1). Never a string |
| `type` | yes | `"native"`, `"erc20"` or `"erc721"` |
| `address` | for `erc20` and `erc721` | The token contract. MUST be absent for `native` |
| `minAmount` | no | The smallest tip accepted. MUST be absent for `erc721` |
| `fees` | no | The [fees](#fees) every tip in this token owes. Absent when it owes none |

`fees` is an object with one or two members. Each key is a fee recipient, and each value says what
that recipient is owed:

| Value | Allowed for | Meaning |
| --- | --- | --- |
| `{ "percent": "2.5" }` | `native`, `erc20` | A percentage of the tip, paid in the tipped token |
| `{ "amount": "500" }` | `native`, `erc20` | A flat amount per tip, paid in the tipped token |
| `{ "amount": "500" }` | `erc721` | A flat amount per tip, paid in the chain's native coin |
| `{ "amount": "1000000", "token": "0x…" }` | `erc721` | A flat amount per tip, paid in the named ERC-20 on the same chain. `token` MUST be absent on `native` and `erc20` entries |

Rules for the whole list:

- Every amount (`minAmount`, a fee's `amount`) is a string holding an unsigned decimal integer in the
  token's smallest unit. There are no decimal fractions, so nothing is rounded.
- A fee value is an object with exactly the members of one row of the table above: `percent` alone,
  `amount` alone, or `amount` and `token` on an `erc721` entry. A value with both `percent` and
  `amount`, with neither, with `percent` on an `erc721` entry, or with any other member makes the
  list invalid.
- A fee's `amount` is greater than 0.
- A fee's `percent` is a string holding a decimal number with at most 4 digits after the point,
  greater than 0 and at most 100.
- A token appears once. Two entries with the same `chainId` and `address`, or two `native` entries
  with the same `chainId`, make the list invalid.
- Every address, including each key of `fees`, follows [Addresses](#addresses). A `fees` object with
  no member, with more than two, or with two keys that are the same address, makes the list invalid.
- A chain ID above 2^53 − 1 cannot be used with this contract. JSON parsers disagree about numbers
  above that limit, so two implementations could read two different chains from the same text.
- There is no chain ticker anywhere in this contract. An entry that carries `chainTicker`, or any
  other member not listed above, makes the list invalid.

A community MUST NOT publish a list that breaks these rules. A client MUST NOT offer a tip in a token
whose entry it cannot read under these rules.

An ERC-20 `transfer` of 0 succeeds and emits a `Transfer` event, so on an `erc20` entry without
`minAmount` and without fees it is a valid tip of `"0"`. A community SHOULD set `minAmount` on every
`native` and `erc20` entry. On an entry with a percentage fee, `minAmount` SHOULD be high enough
that every fee on a tip of `minAmount` is at least 1, since a tip for which a fee comes to 0 is
[rejected](#fees).

Example. The ERC-20 is $BSO on Ethereum mainnet: a tip in it owes 2.5% to one address and has 2.5%
burned. The other addresses are placeholders:

```json
[
  { "chainId": 1, "type": "native", "minAmount": "1000000000000000",
    "fees": { "0xcccccccccccccccccccccccccccccccccccc0001": { "percent": "2.5" } } },
  { "chainId": 1, "type": "erc20", "address": "0xB50cea4c109dc223A10d44c14f521CaeD91DaB5A", "minAmount": "1000000000000000000",
    "fees": {
      "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa0001": { "percent": "2.5" },
      "0x0000000000000000000000000000000000000000": { "percent": "2.5" }
    } },
  { "chainId": 1, "type": "erc721", "address": "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb0001",
    "fees": { "0xcccccccccccccccccccccccccccccccccccc0001": { "amount": "100000000000000" } } },
  { "chainId": 8453, "type": "native" }
]
```

### Proven wallets

An author's proven wallets are the addresses of the entries of `author.wallets`
([BSIP-2](./bsip-2.md#authors)) that are **valid** under
[BSIP-22](./bsip-22.md#verification), in a comment whose own signature is valid.

- The key an entry sits under is ignored. `author.wallets` is keyed by a ticker the author chose, and
  an address is the same on every EVM chain.
- An entry that is invalid or unknown under BSIP-22 is skipped. It is not a proven wallet, and it does
  not stop the author's other entries from counting.
- The tipper's proven wallets are read from the tip reply. The recipient's are read from the parent
  comment, as the community stores it.
- An address that is a proven wallet of the tipper is never a wallet of the recipient for that tip,
  even when the recipient has proven it too.

### The tip claim

A tip is a reply to the comment being tipped. The claim is a pre-emptive challenge answer
([BSIP-4](./bsip-4.md#the-exchange)): the entry of the request's `challengeAnswers` whose key is the
index of the tipping challenge, holding JSON text of this object:

```json
{
  "chainId": 1,
  "txHash": "0x…",
  "feeTxHashes": { "0x0000000000000000000000000000000000000000": "0x…" }
}
```

| Member | Required | Meaning |
| --- | --- | --- |
| `chainId` | yes | The chain ID the transactions are on, as a JSON number with the same limits as in the token list |
| `txHash` | yes | The transaction that carries the tip: `0x` followed by 64 hexadecimal digits |
| `feeTxHashes` | when the tip owes a fee | An object from the recipient of each fee the tip owes to the hash of the transaction that carries that fee, which can be `txHash` |

- `feeTxHashes` says where every fee is. The community looks for a recipient's fee in the
  transaction `feeTxHashes` gives for that recipient, and nowhere else. When the fee is in the
  tip's transaction, the value is `txHash` itself.
- The recipient of every fee the tip owes MUST be a key of `feeTxHashes`. A fee whose recipient is
  not a key is not paid ([Fees](#fees)), and the community does not look for it in `txHash`. A tip
  that owes no fee needs no `feeTxHashes`.
- `feeTxHashes` is never an array and never holds `null`.
- The keys follow [Addresses](#addresses). A community MUST reject a claim whose `feeTxHashes` has
  more than two members or two keys that are the same address.
- A transaction hash is compared by its value, not as text. A client SHOULD write hashes in
  lowercase. A community MUST bring every hash of a claim to lowercase before it compares one with
  another, looks one up, or marks one as used, so that the same transaction written in two letter
  cases is one transaction everywhere in [Acceptance](#acceptance).
- Two fees MAY be in the same transaction. Both recipients then have the same value.
- A community MUST reject a claim that is not JSON text of an object, or that has a member other than
  these three.
- A community reads the claim only at the tipping challenge's own index. A reply with no answer at
  that index carries no claim, and the tipping challenge MUST pass it without prompting the author,
  subject to [A comment cannot carry `tip`](#a-comment-cannot-carry-tip).
- The tipping challenge never sends a `CHALLENGE`. A claim is sent in the `CHALLENGEREQUEST` or not at
  all.

Examples, for a tip in transaction `0xaaa…`. `R1` and `R2` stand for the addresses of fee
recipients:

| The tip owes | Where the fees are | Claim | The community |
| --- | --- | --- | --- |
| No fee | | `{ "chainId": 1, "txHash": "0xaaa…" }` | Looks for no fee |
| A fee to `R1` | In the tip's transaction | `{ "chainId": 1, "txHash": "0xaaa…", "feeTxHashes": { "R1": "0xaaa…" } }` | Looks for the fee in `0xaaa…` |
| A fee to `R1` | In `0xbbb…` | `{ "chainId": 1, "txHash": "0xaaa…", "feeTxHashes": { "R1": "0xbbb…" } }` | Looks for the fee in `0xbbb…` |
| Fees to `R1` and `R2` | Both in `0xbbb…` | `{ "chainId": 1, "txHash": "0xaaa…", "feeTxHashes": { "R1": "0xbbb…", "R2": "0xbbb…" } }` | Looks for both fees in `0xbbb…` |
| Fees to `R1` and `R2` | `R1` in the tip's transaction, `R2` in `0xccc…` | `{ "chainId": 1, "txHash": "0xaaa…", "feeTxHashes": { "R1": "0xaaa…", "R2": "0xccc…" } }` | Looks for one fee in `0xaaa…` and the other in `0xccc…` |
| A fee to `R1` | In the tip's transaction | `{ "chainId": 1, "txHash": "0xaaa…" }` | Rejects the tip: the fee to `R1` is not paid |

The claim is not part of the signed comment. It is not stored with the reply and no other peer sees
it.

### A comment cannot carry `tip`

A community that implements this BSIP MUST reject any comment, post or reply, whose signed publication
has a top-level member named `tip`. The tipping challenge applies this check first, to every comment
it runs for, with or without a claim. A claim sent with such a comment is not verified, and its
transactions are not marked as used.

The check never ran for comments accepted before the challenge was configured. So it does not replace
the client rule in [Displaying a tip](#displaying-a-tip).

### Acceptance

For a reply that carries a claim, a community MUST accept the tip only when all of the following
hold, and MUST reject the publication otherwise:

1. The publication is a reply, not a post.
2. The token list has at least one entry on the claim's `chainId`.
3. The parent comment exists in this community.
4. The tipper is not the recipient: the tip reply and the parent comment are signed by different
   keys.
5. The tipper has at least one [proven wallet](#proven-wallets).
6. The recipient has at least one proven wallet that is not also a proven wallet of the tipper.
7. The RPC endpoint the community uses for `chainId` reports that chain ID. See
   [The chain](#the-chain).
8. The transaction `txHash` is mined and succeeded.
9. It was sent by a proven wallet of the tipper. See [The sender](#the-sender).
10. Its input ends with the [parent binding](#the-parent-binding) for the reply's `parentCid`.
11. It has the [confirmations](#confirmations) the community requires on `chainId`.
12. It moves an accepted token from a proven wallet of the tipper to a proven wallet of the
    recipient. See [Finding the tip](#finding-the-tip).
13. The amount is at least the entry's `minAmount`, when set.
14. The address the tip is paid to is not the recipient of a fee of the entry. See [Fees](#fees).
15. Every fee of the entry comes to more than 0 and was paid. See [Fees](#fees).
16. Neither `txHash` nor a transaction that carries one of the tip's fees is used or held by another
    publication on that chain ID in this community. See below.

A community SHOULD say which rule failed in the `challengeErrors` of the `CHALLENGEVERIFICATION`. The
wording is not specified.

A rejection by the tipping challenge marks no transaction as used. A client that is rejected for a
reason that can pass later, such as too few confirmations, publishes again with the same claim.

A community keeps track of the transactions that claims name, per chain ID:

- When a claim passes rules 1 to 15, the community MUST check rule 16 and hold `txHash` and every
  fee transaction for that publication in one step, so that two publications that arrive together
  with one transaction cannot both pass.
- A transaction is used once the community stores the publication, and a publication stored as
  pending approval counts. It stays used for as long as the community stores that publication,
  whatever happens to it later, such as being disapproved or removed. A community MAY accept the
  transaction again once it no longer stores the publication, for example after it deleted a
  disapproved reply.
- A claim can pass the tipping challenge while the publication still fails, for example at another
  challenge, and is then not stored. The community MAY keep the hold after that, so that a retry of
  the same publication succeeds and a different publication claiming the same transaction does not.

A hold MUST last for as long as the publication's challenge exchange is open. Otherwise a second
publication could pass with the same transaction and the first be stored after it, giving one payment
two tip records. When the exchange ends without the publication being stored, the hold MUST end no
later than 15 minutes after that. Sending the same signed publication again opens a new exchange, and
the hold follows that one. The limit matters because a community rejects a publication whose
`timestamp` is more than five minutes from its clock ([BSIP-4](./bsip-4.md#publication-acceptance)),
so a late retry has to be a newly signed publication, which a hold treats as a different one.

On acceptance the community writes the [tip record](#the-tip-record). A reply that is accepted without
a claim gets no tip record.

### The chain

The same token address, and the same transaction hash, can exist on two chains and mean different
things. Before it reads a transaction, a community MUST ask the endpoint it uses for the claim's
`chainId` for its chain ID (`eth_chainId`) and MUST reject the tip when the answer differs or cannot
be obtained. A community MAY remember a matching answer. It MUST NOT remember a failure.

### Confirmations

A block that was just mined can be replaced, and a transaction in it can disappear with it. A
community can therefore require more than one confirmation per chain ID:

```json
{ "1": 2, "137": 64 }
```

- `tipping/v1/minConfirmations` is JSON text of an object. Each key is a chain ID written as a decimal
  string with no leading zero, no sign and no space (`"1"`, never `"01"`), and MUST be a chain ID that
  an entry of the token list uses. Each value is a JSON number that is a positive integer.
- When the option is present and breaks one of these rules, the community accepts no tips, and a
  client MUST NOT offer one, as with a token list that is not valid.
- A transaction has 1 confirmation while its block is the latest, and one more for each block after
  it: `latest block number − the transaction's block number + 1`.
- A chain ID the option does not name needs 1. Without the option, every chain ID needs 1.
- The number applies to every transaction a claim names.
- The count is of the block the transaction is in when the count is taken. While it verifies one
  claim, a community MUST reject a transaction that has left its block, or moved to another one,
  since the community first read it for that claim. A later retry of the claim is verified afresh,
  from the block the transaction is in then.

A count of blocks is not a check of finality, and a count is a length of time only at one block
time. A community is not required to check an accepted tip again, so a tip accepted from a block
that is later replaced can stay in the comment update with no payment behind it. See
[Verifying a tip against the chain](#verifying-a-tip-against-the-chain).

### The parent binding

A plain transfer names no comment. So every transaction a claim names, the tip transaction and each
transaction that carries a fee, MUST end with a fixed 65-byte suffix that names the parent comment.
The binding is part of the contract: a community cannot turn it off.

The suffix is an [ERC-8021](https://eip.tools/eip/8021) schema-2 suffix whose CBOR map
holds one metadata entry, `m["bso-tip"]`, with the 32 bytes of a hash:

```
hash   = keccak256(UTF-8 bytes of parentCid)
suffix = a1 61 6d                  CBOR map with 1 entry, the key "m"
         a1 67 62736f2d746970      CBOR map with 1 entry, the key "bso-tip" (7 bytes of text)
         58 20 <hash>              CBOR byte string of 32 bytes
         00 2e                     length of the CBOR data: 46, in two bytes
         02                        ERC-8021 schema ID
         8021 8021 8021 8021 8021 8021 8021 8021      ERC-8021 marker, 16 bytes
```

`parentCid` is the string exactly as it appears in the signed reply. It is hashed as written and never
parsed or re-encoded, so a CIDv0 and a CIDv1 of the same content bind differently.

Test vector. The string is an example input and need not be the CID of an existing comment:

```
parentCid = QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG
hash      = 0x9e70d347eb27e5edfa2b03409b020ecdaba0997a7a4806a5c441694ea6bf9b5d
suffix    = 0xa1616da16762736f2d74697058209e70d347eb27e5edfa2b03409b020ecdaba0997a7a4806a5c441694ea6bf9b5d002e0280218021802180218021802180218021
```

A verifier reads the transaction's `input` and requires its last 65 bytes to equal the suffix built
from the reply's `parentCid`. It does not decode CBOR. Nothing may follow the suffix: a transaction
that carries anything after it, such as an ERC-8021 builder code, does not verify.

Where the suffix goes:

- **Native coin.** The transaction's `data` is the suffix.
- **A call to a token contract.** The calldata of `transfer`, `transferFrom` or `burn`, followed by
  the suffix. The ABI decoder ignores trailing calldata, so the call runs as usual. A token contract
  that rejects trailing calldata cannot be tipped.
- **A batch.** The outer transaction's `input` ends with the suffix.

### The sender

Every transaction a claim names MUST be sent by a proven wallet of the tipper: the `from` of the
transaction itself, not only the `from` of a `Transfer` event inside it.

The suffix sits in the outer transaction's `input`, and only the account that sends a transaction
signs its `input`. With this rule the tipper's own key has signed the binding.

This excludes a transaction that another account submits: a sponsored or relayed transaction, an
[ERC-4337](https://eips.ethereum.org/EIPS/eip-4337) user operation, and an
[EIP-5792](https://eips.ethereum.org/EIPS/eip-5792) `wallet_sendCalls` that a bundler or relayer
submits. A transaction the tipper's wallet sends itself is allowed, including an
[EIP-7702](https://eips.ethereum.org/EIPS/eip-7702) batch sent to the tipper's own account, as long
as its `input` ends with the suffix.

### Finding the tip

The claim names no token. The tip in a transaction is found by these rules, in order:

1. If the token list has a `native` entry on the chain ID, and the transaction was sent by a proven
   wallet of the tipper to a proven wallet of the recipient with a value above 0, the tip is that
   value.
2. Otherwise the tip is the first `Transfer` event in the transaction, in log order, that is emitted
   by a contract the token list accepts on that chain ID, goes from a proven wallet of the tipper to a
   proven wallet of the recipient, and has the shape of that entry's `type`.

An ERC-20 `Transfer` has two indexed arguments and the amount in its data. An ERC-721 `Transfer` has
three indexed arguments, the last being the token ID. An event of one shape on an entry of the other
type is ignored.

The `from` of the event in rule 2 need not be the wallet that sent the transaction, but both are
proven wallets of the tipper.

Native coin is recognized only as a direct send. Coin moved by an inner call emits no event and is
not a tip under this contract.

**The tip comes first in a shared transaction.** A fee recipient can also be a proven wallet of the
recipient, for example when a community's owner, who receives a fee at one wallet, is tipped at
another. A batch then holds two transfers of one token to proven wallets of the recipient, the tip
and the fee, and rule 2 can tell them apart only by position. So when a tip and one or more of its fees share a transaction, the tip's
transfer MUST come before the fees' in log order. The fees can follow in any order. Transactions that
are separate can be sent and mined in any order.

### Fees

A token entry can require up to two fees. Each has its own recipient, the key it sits under in the
entry's `fees`, and is paid on top of the tip: the tip is what reached the recipient of the tip, and
the tipper pays the tip and every fee. A tip owes every fee of its token entry: no rule of this BSIP
lets a tip be accepted without one of them.

**The amount owed.** Each fee is computed from the tip alone. No fee is a share of another.

- A flat fee owes its `amount`.
- A percentage fee owes `floor(tip × percent / 100)`. With `percent` written as an integer count of
  ten-thousandths (`"2.5"` is `25000`), that is `tip × count / 1000000` in integer division.

Fees MUST be computed with integers. Paying more than a fee owes is allowed.

**A fee that comes to 0.** A community MUST reject a tip for which a fee of the entry comes to 0.
This happens only with a percentage fee on a very small tip: with a fee of 2.5%, on a tip below 40
of the token's smallest unit.

**A tip to a fee's recipient.** A community MUST reject a tip when the address it is paid to, the
`to` of the tip record, is the recipient of a fee of the token entry. The addresses are compared as
in [Addresses](#addresses). The tip is found first, by the rules of
[Finding the tip](#finding-the-tip), and its address is then checked. An author whose wallet
receives a fee, such as the community's owner, is tipped at another proven wallet, which a client
[chooses](#offering-a-tip). Without this rule a tip and a fee to one address could be told apart
only by trusting the community, most of all for the native coin, where they are two plain sends.

**What a fee is paid in.**

| Entry `type` | Fee value | Paid in |
| --- | --- | --- |
| `native` | either | The native coin |
| `erc20` | either | The tipped ERC-20 |
| `erc721` | `amount` without `token` | The native coin |
| `erc721` | `amount` with `token` | That ERC-20 |

**Where the community looks.** Every fee is a transfer of its own, on the claim's chain ID, from any
proven wallet of the tipper to the fee's recipient, of at least the amount owed. The transaction that
carries a fee is the one [`feeTxHashes`](#the-tip-claim) gives for its recipient. That is `txHash`
itself when the fee is in the tip's transaction. A fee whose recipient is not a key of `feeTxHashes`
is not paid: the community does not look for it in `txHash`.

| Fee is paid in | The fee is |
| --- | --- |
| An ERC-20 | The first `Transfer` event of that token, in log order, in the fee's transaction, from a proven wallet of the tipper to the fee's recipient, of at least the amount owed, that is not the tip's own event |
| The native coin | A transaction other than `txHash`, sent by a proven wallet of the tipper to the fee's recipient, with a value of at least the amount owed. The value `feeTxHashes` gives for its recipient is therefore never `txHash` |

- A transaction that carries a fee MUST pass the checks the tip transaction passes: mined, succeeded,
  [sent by a proven wallet of the tipper](#the-sender), ending with the
  [parent binding](#the-parent-binding), and with the required [confirmations](#confirmations).
- Two ERC-20 fees MAY share a transaction, with each other or with the tip. A native fee is always a
  transaction of its own, so a native tip with two fees is three transactions.
- A key of `feeTxHashes` that is not the recipient of a fee the tip owes is ignored: the community
  does not read that transaction, check it or mark it as used.
- The amount written to the tip record is the amount of the event found, or the value of the native
  transaction.

**A fee to the zero address.** An ERC-20 fee whose recipient is the zero address is paid by calling
`burn(uint256)` on the token contract, with the suffix after its calldata. It is found like any other
ERC-20 fee, by the `Transfer` event from a proven wallet of the tipper to the zero address. Nothing
checks which function was called. See [Burn addresses](#burn-addresses).

**A recipient with code.** A native fee carries the suffix as `data`. An address with code runs that
code on a send that carries data and may revert. This includes many contract wallets, which accept a
plain send and reject one with data, and a wallet that has delegated to a smart account through
EIP-7702. Such a recipient cannot be paid a native fee directly. It can be paid through a contract
that accepts any send and lets anyone forward the balance to it, and the address of that contract is
then the fee's recipient. A community SHOULD check that each recipient of a native fee accepts a send
that carries data.

This BSIP does not say who a fee's recipient is or should be. It can be the community's owner, a
burn address, a fund, or anything else. What a client may conclude from a recipient is in
[Totals and counts](#totals-and-counts).

### Burn addresses

Two addresses are burn addresses under this BSIP. A fee whose recipient is one of them is a **burned
fee**.

| Address | What a payment to it does |
| --- | --- |
| `0x0000000000000000000000000000000000000000` | The zero address. Token contracts emit a `Transfer` to it when a holder destroys tokens. On a token whose `burn(uint256)` does so, the tokens stop existing and the total supply falls |
| `0x000000000000000000000000000000000000dEaD` | An address for which no key is known. Any token can be transferred to it. The tokens stay there and the total supply does not change |

A payment to either cannot be recovered, which is all that the rules of this BSIP rely on. They
differ only in what happens to the supply. Native coin sent to either stays at that address.

A community SHOULD use the zero address as an ERC-20 fee's recipient only for a token whose
`burn(uint256)` emits `Transfer` from the holder to the zero address, lowers the total supply and
accepts trailing calldata. Many such tokens revert on an ordinary `transfer` to the zero address, so
`burn` is the only way to pay the fee. Some older tokens accept an ordinary `transfer` to the zero
address, and there the tokens stay at that address as they would at the second one. For any other
token a community SHOULD use the second address.

A client MUST NOT describe a fee as burned unless its recipient is one of these two addresses.

### The tip record

On acceptance the community writes `tip` at the top level of the tip reply's comment update
([BSIP-5](./bsip-5.md#fields)):

```jsonc
{
  "contract": "tipping/v1",
  "chainId": 1,
  "txHash": "0x…",
  "type": "erc20",          // "native" | "erc20" | "erc721"
  "token": "0x…",           // the token contract; absent for native
  "from": "0x…",            // the tipper's wallet the transfer came from
  "to": "0x…",              // the recipient's wallet it went to
  "amount": "5000000000000000000",   // native and erc20: smallest unit, as a string
  "tokenId": "4242",        // erc721 only, in place of amount
  "fees": {                 // present only when at least one fee was owed
    "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa0001": {   // the fee's recipient, in lowercase
      "token": "0x…",       // the ERC-20 the fee was paid in; absent for a native fee
      "amount": "125000000000000000",   // what was paid
      "txHash": "0x…"       // the transaction that carries it; can equal the tip's txHash
    },
    "0x0000000000000000000000000000000000000000": {
      "token": "0x…",
      "amount": "125000000000000000",
      "txHash": "0x…"
    }
  }
}
```

- `contract` is the exact string `tipping/v1`. It names the rules the tip was accepted under, not the
  software, so every implementation of this BSIP writes the same value.
- `chainId` is a JSON number that is a positive integer of at most 9007199254740991 (2^53 − 1), as
  in [the token list](#the-token-list). A larger number is read differently by different clients.
- A community writes address values with their EIP-55 checksum and the keys of `fees` in lowercase.
  A client reading a record accepts an address, in a value or in a key, exactly when it is valid
  under [Addresses](#addresses): all lowercase, or with a valid checksum. It compares addresses
  without regard to letter case. A record with an address in both cases and a wrong checksum does
  not have the format. Hashes are lowercase.
- `amount` and `tokenId` are strings holding unsigned decimal integers. Exactly one of them is
  present.
- `fees` has one member for each fee that was owed and paid, and at most two. It is absent when no
  fee was owed. Two keys that are the same address in different letter case make the record
  invalid, by the rule in [Addresses](#addresses). A record in which a key of `fees` is the same
  address as `to` does not have the format, since [such a tip is never accepted](#fees).
- A community MUST NOT write a tip record for a reply it did not accept under
  [Acceptance](#acceptance).
- A community MAY remove a tip record later. The reply itself is unaffected.

The tip record is in the comment update and not in the comment. It is asserted by the community, like
every other field of a comment update, and the author's signature does not cover it.

### Clients

A client that implements this BSIP follows this section. A client that does not is unaffected: it
ignores the `tip` field ([BSIP-5](./bsip-5.md#fields)) and the options.

#### Offering a tip

A client MAY offer a tip on a comment only when all of these hold:

- the community has a [tipping challenge](#identifying-the-contract) with a valid token list;
- the tipping challenge's descriptor has no `exclude` items;
- the user has at least one proven wallet, and the client holds the key that sends from it;
- no entry of the user's own `author.wallets` is invalid under BSIP-22. A community rejects a
  publication with such an entry ([BSIP-22](./bsip-22.md#community-acceptance)), so the reply could
  not carry the claim;
- the comment's author has a proven wallet to pay, chosen as below;
- the comment was not signed by the user's own key;
- the client can pay every fee the tip [owes](#fees), including a fee to the zero address;
- the community will not replace the user's identity on the reply (see below);
- the community would accept a reply to the comment from the user
  ([BSIP-4](./bsip-4.md#publication-acceptance)): the comment and its thread's post are not removed,
  deleted, pending approval or disapproved, the post is not archived, it is not locked unless the
  user holds the `owner`, `admin` or `moderator` role, and the user is not banned.

The client SHOULD check the last condition again just before it sends a transaction. The tip is paid
before the reply is published, and a reply that the community rejects for one of these reasons
cannot carry a claim.

The community's other challenges apply to the reply as well. When the client can tell that the user
would fail one of them, for example an allowlist the user is not on, it SHOULD warn the user before
any payment. A client often cannot tell, so this is not a condition of the offer.

A client MUST verify the recipient's wallet proof itself before it sends money
([BSIP-22](./bsip-22.md#clients)). The community checks the same proof, but only after the money has
moved.

**Choosing the recipient's wallet.** The keys of `author.wallets` do not select a chain, so a client
MUST choose by this rule, leaving out any entry whose address is a proven wallet of the user and
any entry whose address is the recipient of a fee of the token entry, since a tip to that address is
[rejected](#fees):

1. the entry under the key `eth`, when it is valid;
2. otherwise the first valid entry, taking the keys in ascending order of their UTF-16 code units.

When no entry qualifies, the client MUST NOT offer a tip. When at least one valid entry was left out
because its address receives a fee of the token entry, the client SHOULD tell the user that a wallet
of this author cannot be tipped in this token for that reason.

**Communities that replace author identities.** When a community sets `pseudonymityMode`
([BSIP-2](./bsip-2.md#pseudonymity)), it stores and serves the reply of an author who is not an
owner, admin or moderator under another key and without `author.wallets`. The community can accept
such a tip, but no client can ever [wallet-check](#displaying-a-tip) it, so it is never displayed. A
client MUST NOT offer a tip when the community sets `pseudonymityMode` and the user holds none of
those roles.

#### Paying

- The client MUST confirm that the endpoint it sends through reports the token entry's `chainId`
  before it sends. A transfer on another chain cannot be verified, and the money has moved anyway.
- The client MUST NOT send a tip below the token entry's `minAmount`. Such a tip reaches the
  recipient and can never be accepted.
- Every transaction MUST be [sent by a proven wallet of the user](#the-sender) and MUST end with the
  [parent binding](#the-parent-binding) built from the `cid` of the comment being tipped, exactly as
  it will appear in the reply's `parentCid`. Nothing follows the suffix.
- The fees owed are computed [with integers](#fees), and the client reads the keys of `fees`
  whatever form they are written in ([Addresses](#addresses)). The client pays every fee of the
  token entry.
- The client MUST NOT send a tip for which a fee comes to 0, and SHOULD tell the user that the tip
  is too small. Such a tip reaches the recipient and can never be accepted.
- The client MUST NOT send a tip to an address that is the recipient of a fee of the token entry.
- Before it sends anything, the client SHOULD show the user the tip, each fee and the address each
  fee goes to, and SHOULD say when a fee is [burned](#burn-addresses).
- An ERC-20 fee to the zero address is paid by calling `burn(uint256)` on the token
  ([Fees](#fees)).
- A native tip and each native fee are separate direct sends. An ERC-20 fee can share the tip's
  transaction only in a batch that the client builds and the user's wallet sends, with the tip's
  transfer placed [before the fees'](#finding-the-tip).
- Separate transactions can be sent at the same time, without waiting for one to be mined before
  the next is sent. The client SHOULD submit the fee transactions before the tip transaction. This
  does not make a fee certain: a fee transaction that reverts still uses its nonce, and the tip
  behind it is mined anyway. A fee that failed can be sent again, in a new transaction that ends
  with the same suffix, and `feeTxHashes` then names that one. The simulation below is what catches
  a fee that would fail every time, such as one to a recipient that rejects a send with data.
- The client SHOULD simulate every transaction, with the suffix in place, before it sends any, and
  SHOULD check that the wallet's balance covers all of them and their gas. A receiver with code, or a
  token contract that rejects trailing calldata, makes a transaction revert.
- For an ERC-20 fee the client SHOULD check that the receipt holds the fee's `Transfer` event: some
  tokens return `false` instead of reverting.

A wallet's own send screen does not add the suffix, so under this contract the client builds and
sends the transactions itself, from a wallet whose key it holds.

#### Publishing the claim

- The client waits until every transaction is mined and has the [confirmations](#confirmations) the
  community requires on that chain ID, then publishes the reply with the
  [claim](#the-tip-claim) keyed by the index of the tipping challenge.
- `feeTxHashes` MUST have a key for the recipient of every fee the tip owes. Its value is the hash
  of the transaction that carries the fee, which is `txHash` when the fee is in the tip's
  transaction.
- The client MUST NOT put a `tip` member in the comment.
- When the publication is rejected for a reason that can pass later, the client publishes again with
  the same claim. The community counts confirmations on its own endpoint, which can be a block behind
  the client's.
- A retry within five minutes of the reply's `timestamp` SHOULD be the same signed publication. After
  that the community rejects it as too old ([BSIP-4](./bsip-4.md#publication-acceptance)), so the
  client signs the reply again with a new `timestamp` and sends the same claim. If that is rejected
  because a transaction is held for the earlier publication, the client retries once the
  [hold](#acceptance) has ended, at most 15 minutes after the earlier publication's challenge
  exchange ended.
- The client SHOULD keep the transaction hashes until the reply is accepted. The payment does not
  expire by itself: the claim can be published with a newly signed reply at any later time. Three
  things can still block it, and the tip stays paid and unrecorded for as long as one of them lasts:
  - the community would reject a reply to the comment from the user, by the last condition of
    [Offering a tip](#offering-a-tip). The claim can be published again if that changes;
  - the reply fails another of the community's challenges, or is rejected for an invalid entry in
    the user's `author.wallets`. The claim can be published again once the reply would pass;
  - the community changed its options. [Acceptance](#acceptance) applies the token list as it is when
    the claim arrives, so a claim fails when one of these happened after the payment: the token
    was removed, its `minAmount` was raised above the tip, a fee was added, a fee was raised above
    what was paid for it, a percentage fee was lowered so that it comes to 0 on the tip, or the
    address the tip was paid to became the recipient of a fee. It can pass again if the options
    change back.

#### Displaying a tip

A client reads a tip only from the `tip` field of a **comment update** whose signature is valid
([BSIP-5](./bsip-5.md#verification)). A client MUST NOT display a tip from a member of the comment
itself, whatever its name: in a community that does not apply this BSIP, an author can sign a comment
with any `tip` member they like.

A tip record is judged by the contract it names. A client displays a `tipping/v1` record under this
BSIP whether or not the community still publishes `tipping/v1/tokens`: the options say what a
community accepts now, and a community that has moved to a later contract, or has stopped accepting
tips, can still serve records it wrote under this one. A client that implements several versions
applies to each record the BSIP its `contract` names.

Before a client displays a tip record as a tip, the record MUST be **wallet-checked**. All of these
hold:

1. `contract` is `tipping/v1`, and the record has the members and formats in
   [The tip record](#the-tip-record), including at most two fees. An address there has the
   format when it is valid under [Addresses](#addresses), whether it is written in lowercase or with
   its checksum. A client treats a record with
   another `contract` value as one it cannot check.
2. The tip reply and the parent comment have valid signatures and are signed by different keys.
3. `from` is a proven wallet of the tip reply's author.
4. `to` is a proven wallet of the parent comment's author, and is not a proven wallet of the tip
   reply's author.

This check needs no network access. It shows that the two addresses belong to the two authors. It
does **not** show that any payment was made: wallet addresses are public, so a community can write a
record that names two real wallets, any amount and a transaction hash it made up.

A client that displays a wallet-checked tip without
[verifying it against the chain](#verifying-a-tip-against-the-chain) trusts the community for all of
the following:

- that the transaction exists on that chain and succeeded;
- that the tipper sent it, and that it ends with the binding for this parent comment;
- that it moved that token and that amount, or that token ID, between those two wallets;
- that each fee in the record was paid, to the recipient it names;
- that no transaction has left the chain since, and that none backs another tip.

A client MUST NOT label a tip as verified, or describe it in words that say the client checked the
payment, unless the tip is chain-verified.

#### Verifying a tip against the chain

A community can write anything into a tip record, so a client that wants to know that a tip was paid
has to read the chain itself. Whether and when it does is the client's choice. A client that does
applies this procedure, with an endpoint of its own choosing for the record's `chainId`. A tip record
is **chain-verified** when it is wallet-checked and all of these hold:

1. The client's endpoint reports the record's `chainId` (`eth_chainId`).
2. The transaction `txHash` is mined, succeeded, and is as deep as the client requires. The client
   sets its own depth. The community's `tipping/v1/minConfirmations` governs acceptance only.
3. The transaction was sent by a proven wallet of the tip reply's author.
4. Its `input` ends with the [parent binding](#the-parent-binding) built from the tip reply's
   `parentCid`.
5. It carries the recorded transfer:
   - `native`: `token` is absent, the transaction was sent by `from` to `to`, and its value equals
     `amount` and is above 0;
   - `erc20`: take the first `Transfer` event in the transaction, in log order, that is emitted by
     `token`, has two indexed arguments, and goes from any proven wallet of the tipper to any proven
     wallet of the recipient. That event goes from `from` to `to`, and its amount equals `amount`;
   - `erc721`: take the first `Transfer` event in the transaction, in log order, that is emitted by
     `token`, has three indexed arguments, and goes from any proven wallet of the tipper to any proven
     wallet of the recipient. That event goes from `from` to `to`, and its token ID equals `tokenId`.
6. For each member of `fees`, with its key as the recipient, the fee's `txHash` passes checks 2 to 4
   and carries the recorded fee:
   - a fee with `token`: a `Transfer` event emitted by that `token`, from a proven wallet of the tip
     reply's author to the recipient, whose amount equals the fee's `amount`, and which is not the
     event of check 5. A burned fee to the zero address is this same event;
   - a fee without `token`: the fee's `txHash` differs from the tip's `txHash`, and that transaction
     was sent to the recipient with a value equal to the fee's `amount`.
7. No other reply the client has loaded has a tip record that passes checks 1 to 6 and names the
   tip's `txHash`, or the `txHash` of one of its fees, on the same `chainId`, as its own tip
   transaction or as the transaction of one of its own fees. When one does, every such record fails
   this check. Two fees of one record can share a transaction.

Check 5 takes the first such event because [the tip comes first](#finding-the-tip) in a shared
transaction. A fee's recipient can also be a proven wallet of the recipient of the tip, and the
tipper can pay from more than one proven wallet. The tip and that fee are then two events of one
token between the same two authors. Without the order, a record that names the later event as the
tip and the earlier one as its fee would pass, and a small tip with a large fee could be displayed as
a large tip. Log order cannot change after acceptance, so a client can check it. The check looks at
the wallets of both authors, as [Finding the tip](#finding-the-tip) does, and not only at `from` and
`to`: either author can have more than one proven wallet. It looks at the recorded `token` only,
because the client cannot know which other tokens the community accepted at the time. The same
holds for an ERC-721 tip: a transaction can move two items of one collection between the same two
authors, and only the first is the tip.

Check 6 asks for no order among fee events. At acceptance a fee is the first event of at least the
amount owed, and the amount owed depends on options a client cannot read back. Nothing is lost by
it: whichever event the record names, the tipper did pay that amount to that recipient, in a
transaction bound to the comment.

Check 7 counts only records that pass checks 1 to 6. Anyone can read a tip's `txHash` from the chain
and write it into a tip record of their own, in a community of their own. That record fails check 3
or check 4, and it must not take the real tip down with it.

The procedure checks the record against the chain. It does not apply the community's other rules of
acceptance again: the token list, `minAmount`, the fees and their recipients can all change after a
tip was accepted, and a client MUST NOT fail a tip because the community's current options would not
accept it. For the same reason a client cannot check that a fee was the fee owed, or that a record
without `fees` owed none.

For a token, the procedure shows that the token contract emitted the recorded `Transfer` event. It
does not show that a balance moved: a contract can emit an event and move nothing. So a chain-verified
token tip is worth as much as the client's trust in that token contract, which is one more reason to
recognize tokens from a trusted source ([Totals and counts](#totals-and-counts)). A chain-verified
native tip has no such limit: the value of a successful transaction did move.

A tip record that the client tried to verify and that does not pass MUST NOT be displayed as
chain-verified, whatever the comment update says, and SHOULD be left out of totals. A client that
cannot reach an endpoint has not verified the tip. It MAY show it as wallet-checked.

Check 7 is best effort. A client sees only the replies it has loaded.

A tip with two fees is up to three transactions to read. The following is advice, not a requirement.
A client can keep the cost down by verifying a tip when its post or reply is opened and not for
every tip in a feed, by sending the reads for one tip, or for one page of tips, as one batched
request, and by remembering a result, by `chainId` and transaction hash, once the block is final.
Until a tip is verified the client shows it as not yet verified.

A client that uses tipping to order comments, or to decide anything about an author, SHOULD use
chain-verified records only, and SHOULD require the chain's `finalized` block or a comparable depth.

#### Totals and counts

These rules apply where a client shows a total or a count of tips, or orders by them:

1. A client SHOULD sum amounts per `chainId` and `token` only. It SHOULD NOT add amounts of two
   tokens, or of the same contract address on two chains.
2. A client SHOULD count only tips that passed the check it applies: wallet-checked at least.
3. A client SHOULD leave out tips that share a transaction with another loaded reply's tip (check 7
   above), whether or not it verifies against the chain. A client that does not verify against the
   chain SHOULD compare a tip only with wallet-checked tips on replies to the same comment: a record
   elsewhere that copies the transaction hash is not a second use of the payment.
4. A client SHOULD take a token's name, symbol and decimals from a source it trusts, not from the
   token contract's own answers, and SHOULD show a token it does not recognize by its address, with
   no value in another currency. A community can accept a token it created and named after a known
   one.
5. A client SHOULD count ERC-721 tips as items, by `tokenId`, apart from amounts.
6. A total is of what reached recipients. A client SHOULD NOT add the amount of a fee to it.
7. A client that shows a number of tippers SHOULD count distinct `from` addresses, not distinct
   authors: one wallet can be proven by any number of author keys.
8. A total covers the replies the client has loaded. A client SHOULD NOT present it as the complete
   total of a comment unless it has loaded every reply.
9. A client MAY treat a fee as money its payer cannot get back when the fee's recipient is a
   [burn address](#burn-addresses), or an address the client's own policy trusts, on the record's
   `chainId`, not to return it. For any other recipient it SHOULD NOT: nothing in a record shows who
   controls an address. Which of an entry's fees it is makes no difference.

   A client trusts a recipient for a `chainId`, not for every chain. The same address can have no
   code, other code or another controller on a second chain. The two burn addresses are the only
   recipients that need no decision about who controls them. A client SHOULD NOT treat a fee to
   one of them as money its payer cannot get back on a chain where that address has code: code there
   can forward or return a payment.
10. A total or a count of tips costs little to inflate
    ([Security Considerations](#security-considerations)). A client SHOULD NOT order comments,
    authors or communities by one. A client that wants a number that is costly to inflate SHOULD use
    the sum of the fees rule 9 allows, per `chainId` and token, from chain-verified records, and
    SHOULD count only fees paid in the native coin, or in a token that it recognizes under rule 4
    and that its own policy trusts to behave as an ordinary token: the payer cannot mint it, nobody
    can take it back from a burn address, and a `Transfer` event of it means a balance moved.
    Recognizing a token says what it is called, not how its contract behaves.

    A fee in any other token can cost nothing. A community's owner can accept a token it created, with
    a fee of 100% to a burn address, mint itself any amount and tip its own comments from a second
    key. Every such record is chain-verified and every such fee passes rule 9. A token contract that
    emits a `Transfer` and moves nothing gives the same result.

## Rationale

**No contract on a chain.** The payment is an ordinary transfer, so the recipient holds the money
before anything is published, the community never holds it, and tipping works on any EVM chain a
community can read. The cost is that everything a contract would enforce is enforced by display: a
tip that skips a fee still reaches the recipient, and the community just does not record it.

**An option key names the contract.** A community record does not carry the name of the challenge
implementation, only the options the owner published. A key of the form
`<contract>/<version>/<name>` lets any implementation claim the contract, and lets a client recognize
it without knowing the implementation. The version is in the key and in the tip record, so a later
contract can run beside this one and old records stay readable.

**Chain IDs, not tickers.** A ticker is a label anyone can reuse for another network. A chain ID is
what a wallet and an endpoint agree on. For the same reason the keys of `author.wallets` are ignored:
a proof shows control of an address, and an address is the same on every EVM chain.

**The claim is a pre-answer, not a comment field.** A field in the signed comment would be stored and
served forever, and would be shown by every client that does not know this BSIP. A pre-answer reaches
only the community, which writes the result where it can also remove it.

**The binding names the parent comment.** Without it, any past payment between the two wallets could
be claimed as a tip, on any comment and in any community. The hash of the CID is used because a
comment's CID is derived from content that includes the community's address, so one payment binds to
one comment in one community. The binding is on fee transactions too: a fee recipient can be the same
address in many communities, and a fee paid once could otherwise be claimed in each. The suffix is
valid ERC-8021, so existing indexers read it, and it is compared as bytes so that no implementation
needs a CBOR decoder.

**The tipper sends the transaction.** If any account could submit it, a relayer could append a suffix
the tipper never chose. The rule is strict on purpose: accepting other senders later would not
invalidate a tip that passes today, while the reverse is not true.

**The first matching transfer is the tip.** The claim names no token, so the rule that picks the
transfer is part of the contract. Otherwise two implementations could record different amounts for
one transaction.

**Fees are keyed by their recipient.** A fee that goes to the address of the community's owner costs
the owner nothing, so it puts no price on a tip the owner pays to itself. A fee to an address the
owner does not control does. A token entry can therefore name more than one recipient, and the
recipient is the key, in the token list, in the claim and in the record. A fee is found by its token
and its recipient, so a recipient that appeared twice could not be told apart, and a key cannot
appear twice. The claim is keyed the same way and not by position, so it has no empty slots and still
matches when a community reorders its fees between the payment and the claim. Each fee is computed
from the tip alone, so no rule is needed for rounding a split.

**Every fee is listed.** If a fee in the tip's transaction were stated by leaving its recipient out
of the claim, it would be stated by absence, and the same fee could also be written with `txHash` as
its value. One key per fee gives one form. The claim then says by itself where each fee is, and a
fee in the tip's transaction is written like any other.

**A declared fee is always owed.** A tip could be let through without a fee in two cases: when the
fee comes to 0, and when its recipient is the address the tip is paid to. Each would be an exception
that a community, a paying client and a verifying client have to apply in the same way. Both tips
are rejected instead. A tip in a token therefore owes every fee of its entry, the claim has a key
for every one of them. A client stops such a tip before it pays, going by the token list it reads
then. A community that changes its fees after the payment can still make the claim fail
([Publishing the claim](#publishing-the-claim)).

**Two fees at most.** A fee in the native coin is a transaction of its own, so each fee can add a
transaction for the tipper to send and for a verifying client to read. Two fees, one for the
community and one for an address it does not control, keep a tip at three transactions.

**A fee is judged by its recipient.** No fee is "the community's" or "the burned one" by its place.
A client decides what a fee means from the address alone, which is the only thing a record proves.

**Two burn addresses.** They are equally unrecoverable. The zero address is named as well because
destroying tokens through the token's own `burn` lowers the supply, which is the point for some
tokens, and the second address is named because it works for every token.

**This BSIP prefers no token.** Which tokens a community accepts, who receives its fees, and which
recipients a client trusts are choices of the community and of the client.

**Chain verification is the client's choice, and its absence is named.** Requiring every client to
read every chain would shut out clients with no endpoint. But a client that does not read the chain
is trusting the community, and saying so costs nothing. The two levels, and the rule on the word
"verified", keep a display from claiming more than the client checked.

**A client checks the record, not the rules.** A community changes its fees and its token list over
time. A client that applied today's options to an old tip would fail tips that were accepted
correctly.

**One version per BSIP.** A client that checks a tip applies the rules named in `contract`. A change
that would make a `tipping/v1` record mean something else therefore needs a new name, and a new name
gets its own specification.

## Backwards Compatibility

This BSIP adds an opt-in convention and changes no existing record.

- A client that does not implement it ignores the `tip` field of a comment update and the options, as
  [BSIP-5](./bsip-5.md#fields) and [BSIP-3](./bsip-3.md#anti-spam-configuration) already allow.
- A comment published before a community configured the tipping challenge can carry its own `tip`
  member. Clients are unaffected because they read the comment update only.
- A wallet entry signed with a string older than [BSIP-22](./bsip-22.md#backwards-compatibility) is
  not a proven wallet. Its author signs a new proof before tipping or being tipped.
- The claim needs `challengeAnswers` to be a record keyed by challenge index
  ([BSIP-4](./bsip-4.md#the-exchange)). An implementation that sends a positional array cannot carry
  it.
- Versions of the reference implementation up to 0.3.2 publish one fee per token as `fee`, with its
  recipient in a `tipping/v1/feeRecipient` option, take `feeTxHash` in the claim and write `fee` in
  the record. That shape was never specified by a BSIP. A token entry with a `fee` member is invalid
  under this BSIP, and a record with a `fee` member is one a client cannot check.

## Reference Implementation

[`@bitsocial/tipping-challenge`](https://github.com/bitsocialnet/tipping-challenge), a challenge for
pkc-js. Version 0.3.2 implements this BSIP except for [Fees](#fees): it has the earlier single-fee
shape described under Backwards Compatibility. Its tests include an end-to-end run in which a
community verifies tips paid on a local chain. Its README covers what this BSIP leaves to the
implementation: installation, the private `rpcUrls` option, the checks made when settings are saved,
state and logs.

## Security Considerations

**What a displayed tip proves.** A tip record is the community's statement. Wallet-checked, it proves
two addresses belong to two authors and nothing about money. Chain-verified, it proves a transaction
that the community cannot have invented: a native payment, or a `Transfer` event of the named token
contract, which is a payment when that contract is an honest token. Clients that do not read the
chain should make their displays match what they checked ([Displaying a tip](#displaying-a-tip)).

**A community can hide a tip.** It can decline to write a tip record, or remove one. The payment has
already been made and is not affected.

**A tip to yourself is cheap.** One person with two keys and two wallets passes every rule of
[Acceptance](#acceptance). Nothing in a transfer tells this apart from a tip between two people. What
it costs is gas plus the fees, and a fee costs the payer nothing when the payer controls its
recipient, as a community's owner does for a fee paid to the owner. A community owner can also accept
a token it created. So a tip count or total says how much moved, not how many people valued a
comment. The only amount a self-tipper cannot get back is a fee to a recipient they do not control:
a [burn address](#burn-addresses), or another address outside their reach. Even that holds only for
the native coin and for a token the self-tipper cannot create: a fee in a token they mint costs them
nothing, burned or not. A record does not show who controls an address or who can mint a token, so
which recipients and which tokens count is a judgment each client makes
([Totals and counts](#totals-and-counts), rules 9 and 10).

**Reorganizations.** A tip accepted at a shallow depth can lose its transaction, and the record stays.
Only a client that reads the chain, at a depth it chose, is protected.

**The payment names the parent, not the reply.** The tipper signs the suffix, which names the parent
comment. The claim that links a payment to one reply is outside the signed comment. A community could
therefore attach a real payment to a different reply by the same tipper to the same parent. It cannot
attach it to another parent, another tipper or another community. This is accepted in `tipping/v1`.

**One transaction, one tip.** Rule 16 of [Acceptance](#acceptance) rests on the community's own
records. A community can write the same transaction into several records. Check 7 of chain
verification catches this among the replies a client has loaded and no further.

**The client holds a key.** The suffix and the sender rule mean the client builds and signs the
transaction, so the tipping wallet's key is in the client. A separate connected wallet, an exchange
withdrawal and a contract wallet cannot produce a tip under this contract, and no relayer or paymaster
can pay its gas. A client SHOULD treat the wallet as a spending wallet that the user funds with small
amounts.

**Paying before the community checks.** Money moves before the reply is published. A client that
skips a check in [Offering a tip](#offering-a-tip) or [Paying](#paying), such as the recipient's
wallet proof or its endpoint's chain ID, can send money that no community will record as a tip, and
there is no refund.

**Fees a tipper did not expect.** The tipper pays every fee on top of the tip, to addresses the
community chose. A client that does not show them before sending
([Paying](#paying)) lets a community take more than the user meant to spend.

**Authors hidden by the community.** A community that replaces author identities
([BSIP-2](./bsip-2.md#pseudonymity)) serves comments without the author's wallets. Such a comment has
no proven wallet, so it cannot be tipped, and a tip paid by such an author is accepted but can never
be displayed. Tipping there works only between owners, admins and moderators, whose identities are
kept. The rule in [Offering a tip](#offering-a-tip) keeps a client from sending money into the second
case.

**Excused authors.** A challenge does not run for an author its `exclude` matches, so a tipping
challenge with `exclude` would take that author's payment and record nothing. That is why a community
must not configure it and why a client does not offer a tip when it is set
([Identifying the contract](#identifying-the-contract), [Offering a tip](#offering-a-tip)).

**Abuse and spam.** The tipping challenge is not an anti-spam measure: it passes every reply without a
claim. A claim cannot be replayed on another comment or community because of the binding, or on
another reply because of rule 16. A community SHOULD NOT treat a tip as proof of good behavior, since
a tip to yourself costs little.

**Privacy.** A tip links two author keys to two addresses on a public chain, with the amount and the
time. The suffix marks the transaction as a tip, and anyone who holds a comment's CID can hash it and
find the payments made for that comment, whether or not the reply was accepted or the record is still
shown. The claim itself is seen only by the community. A client that verifies against the chain tells
its endpoint which transactions it looks up, and so which threads its user reads.

**Resource cost.** Each claim makes the community read up to three transactions and their receipts
from an endpoint. The wallet checks of rules 5 and 6 need no network and come first, so a claim costs
an endpoint request only when it comes with valid proofs. The community's other challenges and its
rate limits apply as for any publication. A chain-verifying client pays the same reads for each tip
it checks.

## Copyright

Copyright and related rights waived via [CC0](../LICENSE.md).
