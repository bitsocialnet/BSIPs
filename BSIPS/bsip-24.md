---
bsip: 24
title: Tipping (tipping/v1)
description: How a community verifies a wallet-to-wallet tip attached to a reply, and how clients pay, check and display it.
author: Rinse (@Rinse12)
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
publishes to say which tokens it accepts, the claim a client sends, the rules a community applies to
it, the record it writes, and what a client does to offer a tip, pay it, check it and display it.
There is no tipping contract on any chain and no chain of its own. A payment is a native coin send, an
ERC-20 transfer or an ERC-721 transfer on an existing EVM chain, with a 65-byte suffix that names the
tipped comment.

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
- **Chain ID** — the EIP-155 chain ID of an EVM chain, as a number.
- **Smallest unit** — the unit in which a token contract counts balances, for example wei for ETH.
- **Community fee** — the fee of a token entry's `fee` member, paid to `tipping/v1/feeRecipient`.
- **Second fee** — the fee of a token entry's `secondFee` member, paid to the address that entry
  names. See [The second fee](#the-second-fee).
- **Burn address** — one of the two addresses in [Burn addresses](#burn-addresses).

Addresses are compared without regard to letter case everywhere in this BSIP.

### Identifying the contract

A community that accepts tips publishes these `publicOptions` on its tipping challenge. Option values
are strings ([BSIP-3](./bsip-3.md#anti-spam-configuration)); two of them hold JSON text.

| Public option | Required | Value |
| --- | --- | --- |
| `tipping/v1/tokens` | yes | JSON text of the [token list](#the-token-list) |
| `tipping/v1/feeRecipient` | when any token has a `fee` | The address that receives the community fee |
| `tipping/v1/minConfirmations` | no | JSON text of an object from chain ID to the [confirmations](#confirmations) a claimed transaction needs |

The key `tipping/v1/tokens` is what identifies the contract. A community MUST NOT publish it on a
challenge that does not apply the rules of this BSIP. The descriptor's other members, including
`type` and `description`, say nothing about tipping, and a client MUST NOT use them, or any name of an
implementation, to decide whether a community accepts tips.

The tipping challenge of a community is the first entry of `challenges`, in array order, whose
`publicOptions` has the key `tipping/v1/tokens`. A community SHOULD NOT configure more than one. When
the value of that key is not a valid token list, the community accepts no tips, and a client MUST NOT
treat the community as broken for it.

`tipping/v1/feeRecipient` is `0x` followed by 40 hexadecimal digits. A community MUST publish it when
any token has a `fee` and MUST NOT publish it otherwise. A `secondFee` names its own recipient and
does not need this option. A community that requires more than one
confirmation on any chain MUST publish `tipping/v1/minConfirmations`, so that a client knows how long
to wait.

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
| `fee` | no | The community fee for a tip in this token. Absent when the community charges none |
| `secondFee` | no | The [second fee](#the-second-fee) for a tip in this token, and the address it is paid to. Absent when there is none |

`fee` is one of:

| Shape | Allowed for | Meaning |
| --- | --- | --- |
| `{ "percent": "2.5" }` | `native`, `erc20` | A percentage of the tip, paid in the same token, on top of the tip |
| `{ "amount": "500" }` | `native`, `erc20` | A flat amount per tip, paid in the same token |
| `{ "amount": "1000000", "token": "0x…" }` | `erc721` | A flat amount per tip, paid in the named ERC-20 on the same chain. `token` is REQUIRED here and MUST be absent elsewhere |

`secondFee` is one of the same three shapes with one more member, `to`, which is REQUIRED: the
address the second fee is paid to. For example `{ "to": "0x…", "percent": "2.5" }`. An entry can have
`fee`, `secondFee`, both or neither, and the two need not have the same shape.

Rules for the whole list:

- Every amount (`minAmount`, `fee.amount`, `secondFee.amount`) is a string holding an unsigned
  decimal integer in the token's smallest unit. There are no decimal fractions, so nothing is rounded.
- `fee.percent` and `secondFee.percent` are strings holding a decimal number with at most 4 digits
  after the point, greater than 0 and at most 100.
- A token appears once. Two entries with the same `chainId` and `address`, or two `native` entries
  with the same `chainId`, make the list invalid.
- An address is `0x` followed by 40 hexadecimal digits, never a name. An address with letters in both
  cases MUST carry a valid [EIP-55](https://eips.ethereum.org/EIPS/eip-55) checksum. All lowercase is
  valid.
- A chain ID above 2^53 − 1 cannot be used with this contract. JSON parsers disagree about numbers
  above that limit, so two implementations could read two different chains from the same text.
- There is no chain ticker anywhere in this contract. An entry that carries `chainTicker`, or any
  other member not listed above, makes the list invalid.

A community MUST NOT publish a list that breaks these rules. A client MUST NOT offer a tip in a token
whose entry it cannot read under these rules.

The fee owed for a tip of `amount` is:

- `fee.amount`, for a flat fee;
- `floor(amount × percent / 100)`, for a percentage fee. With `percent` written as an integer count
  of ten-thousandths (`"2.5"` is `25000`), that is `amount × count / 1000000` in integer division.

The second fee owed is computed the same way from `secondFee`. Each is computed from the tip alone:
neither is a share of the other, and the tipper pays the tip, the community fee and the second fee.

Fees MUST be computed with integers. When a fee owed is 0, that fee is not owed. Paying more than a
fee owed is allowed.

An ERC-20 `transfer` of 0 succeeds and emits a `Transfer` event, so on an `erc20` entry without
`minAmount` it is a valid tip of `"0"`, and a percentage fee on it is 0. A community SHOULD set
`minAmount` on every `native` and `erc20` entry.

Example. The first ERC-20 is $BSO on Ethereum mainnet, with a second fee paid to a
[burn address](#burn-addresses). The other addresses are placeholders:

```json
[
  { "chainId": 1, "type": "native", "minAmount": "1000000000000000", "fee": { "percent": "2" }, "secondFee": { "to": "0xcccccccccccccccccccccccccccccccccccc0002", "percent": "1" } },
  { "chainId": 1, "type": "erc20", "address": "0xB50cea4c109dc223A10d44c14f521CaeD91DaB5A", "minAmount": "1000000000000000000", "fee": { "percent": "2.5" }, "secondFee": { "to": "0x0000000000000000000000000000000000000000", "percent": "2.5" } },
  { "chainId": 1, "type": "erc721", "address": "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb0001", "fee": { "amount": "1000000", "token": "0xB50cea4c109dc223A10d44c14f521CaeD91DaB5A" } },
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
index of the tipping challenge, holding JSON text.

```json
{ "challengeAnswers": { "2": "{\"chainId\":1,\"txHash\":\"0x…\",\"feeTxHash\":\"0x…\",\"secondFeeTxHash\":\"0x…\"}" } }
```

| Member | Required | Meaning |
| --- | --- | --- |
| `chainId` | yes | The chain ID the transactions are on, as a JSON number with the same limits as in the token list |
| `txHash` | yes | The transaction that carries the tip: `0x` followed by 64 hexadecimal digits |
| `feeTxHash` | no | The transaction that carries the community fee, when it is not `txHash`. Absent when no community fee is owed or it is in the tip's own transaction |
| `secondFeeTxHash` | no | The transaction that carries the second fee, when it is not `txHash`. Absent when no second fee is owed or it is in the tip's own transaction |

- A community MUST reject a claim that is not JSON text of an object, or that has a member other than
  these four.
- A community reads the claim only at the tipping challenge's own index. A reply with no answer at
  that index carries no claim, and the tipping challenge MUST pass it without prompting the author,
  subject to [A comment cannot carry `tip`](#a-comment-cannot-carry-tip).
- The tipping challenge never sends a `CHALLENGE`. A claim is sent in the `CHALLENGEREQUEST` or not at
  all.

The claim is not part of the signed comment. It is not stored with the reply and no other peer sees
it.

### A comment cannot carry `tip`

A community that implements this BSIP MUST reject any comment, post or reply, whose signed publication
has a top-level member named `tip`. The tipping challenge applies this check first, to every comment
it runs for, with or without a claim. A claim sent with such a comment is not verified, and its
transactions are not marked as used.

The check does not run for an author the community excuses from the tipping challenge with an
`exclude` rule, and it never ran for comments accepted before the challenge was configured. So it does
not replace the client rule in [Displaying a tip](#displaying-a-tip).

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
14. The community fee and the second fee, each when it is owed, were paid. See [The fee](#the-fee)
    and [The second fee](#the-second-fee).
15. Neither `txHash` nor a fee transaction has backed another accepted tip on that chain ID in this
    community. The fee transactions are the transaction that carries the community fee and the one
    that carries the second fee.

A community SHOULD say which rule failed in the `challengeErrors` of the `CHALLENGEVERIFICATION`. The
wording is not specified.

A rejection by the tipping challenge marks no transaction as used. A client that is rejected for a
reason that can pass later, such as too few confirmations, publishes again with the same claim.

A claim can pass the tipping challenge while the publication still fails, for example at another
challenge. A community MAY hold the claimed transactions for that publication, so that a retry of it
succeeds and a different publication claiming the same transaction does not. A hold MUST end no later
than 15 minutes after it was placed unless the publication was accepted. This matters because a
community rejects a publication whose `timestamp` is more than five minutes from its clock
([BSIP-4](./bsip-4.md#publication-acceptance)), so a late retry has to be a newly signed publication,
which a hold treats as a different one.

On acceptance the community writes the [tip record](#the-tip-record). A reply that is accepted without
a claim, or whose author is excused from the tipping challenge, gets no tip record.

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
  string, and MUST be a chain ID that an entry of the token list uses. Each value is a JSON number
  that is a positive integer.
- A transaction has 1 confirmation while its block is the latest, and one more for each block after
  it: `latest block number − the transaction's block number + 1`.
- A chain ID the option does not name needs 1. Without the option, every chain ID needs 1.
- The number applies to every transaction a claim names.
- The count is of the block the transaction is in when the count is taken. A community MUST reject a
  transaction that has left its block, or moved to another one, since the community first read it.

A count of blocks is not a check of finality, and a count is a length of time only at one block
time. A community is not required to check an accepted tip again, so a tip accepted from a block
that is later replaced can stay in the comment update with no payment behind it. See
[Verifying a tip against the chain](#verifying-a-tip-against-the-chain).

### The parent binding

A plain transfer names no comment. So every transaction a claim names, the tip transaction and each
fee transaction when there is one, MUST end with a fixed 65-byte suffix that names the parent
comment. The binding is part of the contract: a community cannot turn it off.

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
- **ERC-20 and ERC-721.** The `transfer` or `transferFrom` calldata, followed by the suffix. The ABI
  decoder ignores trailing calldata, so the call runs as usual. A token contract that rejects trailing
  calldata cannot be tipped.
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

### The fee

The community fee is a transfer of its own, on the same chain ID, from any proven wallet of the
tipper to `tipping/v1/feeRecipient`, of at least the fee owed. It is paid on top of the tip: the tip is what
reached the recipient.

| Fee is paid in | Where the community looks |
| --- | --- |
| An ERC-20 | The first `Transfer` event, in log order, of that token from a proven wallet of the tipper to the fee recipient, of at least the fee owed, that is not the tip's own event. It is looked for in `feeTxHash` when given, else in `txHash` |
| The native coin | `feeTxHash` MUST be given and MUST differ from `txHash`. That transaction MUST be sent by a proven wallet of the tipper to the fee recipient with a value of at least the fee owed |

The fee transaction MUST pass the checks the tip transaction passes: mined, succeeded,
[sent by a proven wallet of the tipper](#the-sender), ending with the
[parent binding](#the-parent-binding), and with the required [confirmations](#confirmations).

The `fee.amount` of the tip record is the amount of that event, or the value of the native fee
transaction.

When the tip and its fee share a transaction, the tip's transfer MUST come before the fee's in log
order. The tip is the first matching transfer ([Finding the tip](#finding-the-tip)), so when the fee
recipient is also a proven wallet of the recipient, which happens when a community's owner is tipped,
a fee placed first would be read as the tip.

When no fee is owed, a community MUST ignore `feeTxHash`: it does not read that transaction, check it
or mark it as used.

The native fee transaction carries the suffix as `data`. An address with code runs that code on a send
that carries data and may revert, which includes a contract and a wallet that has delegated to a smart
account through EIP-7702. A community that charges a native fee SHOULD set the fee recipient to an
address that accepts such a send.

### The second fee

A token entry can charge a second fee, paid to the address in its `secondFee.to` and not to the fee
recipient. It lets part of what a tip costs go to an address the community's owner does not control:
a [burn address](#burn-addresses), or any other address the community chooses. This BSIP does not
check who controls `to`. What a client may conclude from it is in
[Totals and counts](#totals-and-counts).

The second fee is a transfer of its own, on the same chain ID, from any proven wallet of the tipper to
`secondFee.to`, of at least the second fee owed. It is paid on top of the tip and the community fee.

| Second fee is paid in | Where the community looks |
| --- | --- |
| An ERC-20 | The first `Transfer` event, in log order, of that token from a proven wallet of the tipper to `secondFee.to`, of at least the second fee owed, that is neither the tip's own event nor the community fee's. It is looked for in `secondFeeTxHash` when given, else in `txHash`. `secondFeeTxHash` MAY name the same transaction as `feeTxHash` |
| The native coin | `secondFeeTxHash` MUST be given and MUST differ from `txHash` and from the transaction that carries the community fee. That transaction MUST be sent by a proven wallet of the tipper to `secondFee.to` with a value of at least the second fee owed |

- The transaction that carries the second fee MUST pass the checks the tip transaction passes: mined,
  succeeded, [sent by a proven wallet of the tipper](#the-sender), ending with the
  [parent binding](#the-parent-binding), and with the required [confirmations](#confirmations).
- The `secondFee.amount` of the tip record is the amount of that event, or the value of the native
  transaction.
- When the tip and the second fee share a transaction, the tip's transfer MUST come before the second
  fee's in log order, for the reason given in [The fee](#the-fee).
- `secondFee.to` MUST NOT be the address in `tipping/v1/feeRecipient`. A community that wants one
  address to receive everything uses `fee` alone. A community MUST reject a tip in a token whose
  entry breaks this rule, and a client MUST NOT offer one.
- When no second fee is owed, a community MUST ignore `secondFeeTxHash`: it does not read that
  transaction, check it or mark it as used.

A native second fee carries the suffix as `data`, like a native community fee, so its recipient has to
accept a send that carries data. Many contract wallets accept a plain send and reject one that
carries data. Both burn addresses accept it.

### Burn addresses

Two addresses are burn addresses under this BSIP. A second fee whose `to` is one of them is a
**burned fee**.

| Address | What a payment to it does |
| --- | --- |
| `0x0000000000000000000000000000000000000000` | The zero address. Many token contracts emit a `Transfer` to it when a holder destroys tokens, for example through a `burn` function, and lower the total supply. Many of the same contracts revert on an ordinary `transfer` to it |
| `0x000000000000000000000000000000000000dEaD` | An address for which no key is known. Any token can be transferred to it. The tokens stay there and the total supply does not change |

Native coin sent to either cannot be recovered.

A burned fee is found like any other second fee, by the `Transfer` event from a proven wallet of the
tipper to that address. With the zero address as `to`, the tipper pays an ERC-20 second fee by
calling the token's function that destroys tokens, with the suffix after its calldata. A community
SHOULD set the zero address only for a token it has checked: destroying tokens emits `Transfer` from
the holder to the zero address, and the function accepts trailing calldata. For any other token it
SHOULD use the second address.

A client MUST NOT describe a fee as burned unless it is a second fee whose `to` is one of these two
addresses.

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
  "amount": "5000000",      // native and erc20: smallest unit, as a string
  "tokenId": "4242",        // erc721 only, in place of amount
  "fee": {                  // present only when a fee was owed
    "txHash": "0x…",
    "to": "0x…",            // the fee recipient
    "amount": "125000",     // what was paid
    "token": "0x…"          // the fee token; absent for a native fee
  },
  "secondFee": {            // present only when a second fee was owed
    "txHash": "0x…",
    "to": "0x…",            // the entry's secondFee.to when the tip was accepted
    "amount": "125000",     // what was paid
    "token": "0x…"          // the fee token; absent for a native fee
  }
}
```

- `contract` is the exact string `tipping/v1`. It names the rules the tip was accepted under, not the
  software, so every implementation of this BSIP writes the same value.
- Addresses are written with their EIP-55 checksum. Hashes are lowercase.
- `amount` and `tokenId` are strings holding unsigned decimal integers. Exactly one of them is
  present.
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
- the user has at least one proven wallet, and the client holds the key that sends from it;
- the comment's author has a proven wallet to pay, chosen as below;
- the comment was not signed by the user's own key;
- the user is not excused from the tipping challenge, as far as the client can tell (see below);
- the community will not replace the user's identity on the reply (see below).

**Excused authors.** The tipping challenge does not run for an author matched by one of its `exclude`
items ([BSIP-3](./bsip-3.md#anti-spam-configuration)), and a reply it did not run for gets no tip
record, however valid the payment. A client MUST NOT offer a tip when it can determine that the user
matches an `exclude` item of the tipping challenge for a reply, for example by a role the user holds
in the community. Some items depend on facts only the community knows. When the client cannot rule a
match out, it SHOULD tell the user that the tip may not be recorded before any money is sent. A
community SHOULD NOT configure `exclude` on its tipping challenge: the challenge prompts nobody, so
excusing an author from it only stops that author's tips from being recorded.

**Communities that replace author identities.** When a community sets `pseudonymityMode`
([BSIP-2](./bsip-2.md#pseudonymity)), it stores and serves the reply of an author who is not an
owner, admin or moderator under another key and without `author.wallets`. The community can accept
such a tip, but no client can ever [wallet-check](#displaying-a-tip) it, so it is never displayed. A
client MUST NOT offer a tip when the community sets `pseudonymityMode` and the user holds none of
those roles.

A client MUST verify the recipient's wallet proof itself before it sends money
([BSIP-22](./bsip-22.md#clients)). The community checks the same proof, but only after the money has
moved.

**Choosing the recipient's wallet.** The keys of `author.wallets` do not select a chain, so a client
MUST choose by this rule, leaving out any entry whose address is a proven wallet of the user:

1. the entry under the key `eth`, when it is valid;
2. otherwise the first valid entry, taking the keys in ascending order of their UTF-16 code units.

When no entry qualifies, the client MUST NOT offer a tip.

#### Paying

- The client MUST confirm that the endpoint it sends through reports the token entry's `chainId`
  before it sends. A transfer on another chain cannot be verified, and the money has moved anyway.
- Every transaction MUST be [sent by a proven wallet of the user](#the-sender) and MUST end with the
  [parent binding](#the-parent-binding) built from the `cid` of the comment being tipped, exactly as
  it will appear in the reply's `parentCid`. Nothing follows the suffix.
- The client MUST NOT send a tip below the token entry's `minAmount`. Such a tip reaches the
  recipient and can never be accepted.
- The community fee and the second fee owed are computed [with integers](#the-token-list).
- Before it sends anything, the client SHOULD show the user the tip, each fee and the address each
  fee goes to, and SHOULD say when a fee is [burned](#burn-addresses).
- A native tip, a native community fee and a native second fee are separate direct sends: up to three
  transactions. A token fee can share the tip's transaction only in a batch that the client builds
  and the user's wallet sends, with the tip's transfer placed before the fees'
  ([The fee](#the-fee), [The second fee](#the-second-fee)).
- The client SHOULD simulate every transaction, with the suffix in place, before it sends any, and
  SHOULD check that the wallet's balance covers all of them and their gas. A receiver with code, or a
  token contract that rejects trailing calldata, makes a transaction revert.
- When a fee is its own transaction, the client SHOULD send the fee transactions first and the tip
  transaction last, so that a tip is never out while a fee cannot be paid. For a token fee the client SHOULD check that the receipt holds the fee's `Transfer`
  event: some tokens return `false` instead of reverting.

A wallet's own send screen does not add the suffix, so under this contract the client builds and
sends the transactions itself, from a wallet whose key it holds.

#### Publishing the claim

- The client waits until every transaction is mined and has the [confirmations](#confirmations) the
  community requires on that chain ID, then publishes the reply with the
  [claim](#the-tip-claim) keyed by the index of the tipping challenge.
- The client MUST NOT put a `tip` member in the comment.
- When the publication is rejected for a reason that can pass later, the client publishes again with
  the same claim. The community counts confirmations on its own endpoint, which can be a block behind
  the client's.
- A retry within five minutes of the reply's `timestamp` SHOULD be the same signed publication. After
  that the community rejects it as too old ([BSIP-4](./bsip-4.md#publication-acceptance)), so the
  client signs the reply again with a new `timestamp` and sends the same claim. If that is rejected
  because the transaction is held for the earlier publication, the client retries once the
  [hold](#acceptance) has ended, at most 15 minutes after the earlier attempt.
- The client SHOULD keep the transaction hashes until the reply is accepted. The payment does not
  expire: the claim can be published with a newly signed reply at any later time.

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
   [The tip record](#the-tip-record). A client treats a record with another `contract` value as one
   it cannot check.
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
- that the fee and the second fee in the record were paid;
- that the transaction has not left the chain since, and that it backs no other tip.

A client MUST NOT label a tip as verified, or describe it in words that say the client checked the
payment, unless the tip is chain-verified.

#### Verifying a tip against the chain

Chain verification is OPTIONAL. A client that does it applies this procedure, with an endpoint of its
own choosing for the record's `chainId`. A tip record is **chain-verified** when it is wallet-checked
and all of these hold:

1. The client's endpoint reports the record's `chainId` (`eth_chainId`).
2. The transaction `txHash` is mined, succeeded, and is as deep as the client requires. The client
   sets its own depth. The community's `tipping/v1/minConfirmations` governs acceptance only.
3. The transaction was sent by a proven wallet of the tip reply's author.
4. Its `input` ends with the [parent binding](#the-parent-binding) built from the tip reply's
   `parentCid`.
5. It carries the recorded transfer:
   - `native`: `token` is absent, the transaction was sent by `from` to `to`, and its value equals
     `amount` and is above 0;
   - `erc20`: a `Transfer` event emitted by `token`, with two indexed arguments, from `from` to `to`,
     whose amount equals `amount`;
   - `erc721`: a `Transfer` event emitted by `token`, with three indexed arguments, from `from` to
     `to`, whose token ID equals `tokenId`.
6. When the record has `fee`, the transaction `fee.txHash` passes checks 2 to 4 and carries the
   recorded fee:
   - a fee with `token`: a `Transfer` event emitted by `fee.token`, from a proven wallet of the tip
     reply's author to `fee.to`, whose amount equals `fee.amount`, and which is not the event of
     check 5;
   - a fee without `token`: `fee.txHash` differs from `txHash`, and that transaction was sent to
     `fee.to` with a value equal to `fee.amount`.

   When the record has `secondFee`, the same holds for it, reading `secondFee` for `fee`. Its
   `Transfer` event is also not the community fee's event, and a `secondFee` without `token` has a
   `txHash` that also differs from `fee.txHash`.
7. No other reply the client has loaded has a tip record that names `txHash`, `fee.txHash` or
   `secondFee.txHash`, on the same `chainId`, as its tip transaction or one of its fee transactions.
   When one does, every record that names the shared transaction fails this check.

The procedure checks the record against the chain. It does not apply the community's rules of
acceptance again: the token list, `minAmount`, the fees and their recipients can all change after a
tip was accepted, and a client MUST NOT fail a tip because the community's current options would not
accept it. For the same reason a client cannot check that a fee was the fee owed, or that a record
without `fee` or `secondFee` owed none.

For a token, the procedure shows that the token contract emitted the recorded `Transfer` event. It
does not show that a balance moved: a contract can emit an event and move nothing. So a chain-verified
token tip is worth as much as the client's trust in that token contract, which is one more reason to
recognize tokens from a trusted source ([Totals and counts](#totals-and-counts)). A chain-verified
native tip has no such limit: the value of a successful transaction did move.

A tip record that the client tried to verify and that does not pass MUST NOT be displayed as
chain-verified, whatever the comment update says, and SHOULD be left out of totals. A client that
cannot reach an endpoint has not verified the tip. It MAY show it as wallet-checked.

Check 7 is best effort. A client sees only the replies it has loaded.

A client that uses tipping to order comments, or to decide anything about an author, SHOULD use
chain-verified records only, SHOULD require the chain's `finalized` block or a comparable depth, and
SHOULD go by fees the payer cannot get back and not by tips
([Totals and counts](#totals-and-counts)).

#### Totals and counts

These rules apply where a client shows a total or a count of tips, or orders by them:

1. A client SHOULD sum amounts per `chainId` and `token` only. It SHOULD NOT add amounts of two
   tokens, or of the same contract address on two chains.
2. A client SHOULD count only tips that passed the check it applies: wallet-checked at least.
3. A client SHOULD leave out tips that share a transaction with another loaded reply's tip (check 7
   above), whether or not it verifies against the chain.
4. A client SHOULD take a token's name, symbol and decimals from a source it trusts, not from the
   token contract's own answers, and SHOULD show a token it does not recognize by its address, with
   no value in another currency. A community can accept a token it created and named after a known
   one.
5. A client SHOULD count ERC-721 tips as items, by `tokenId`, apart from amounts.
6. A total is of what reached recipients. A client SHOULD NOT add `fee.amount` or
   `secondFee.amount` to it.
7. A client that shows a number of tippers SHOULD count distinct `from` addresses, not distinct
   authors: one wallet can be proven by any number of author keys.
8. A total covers the replies the client has loaded. A client SHOULD NOT present it as the complete
   total of a comment unless it has loaded every reply.
9. A client MAY treat a second fee as money its payer cannot get back when `secondFee.to` is a
   [burn address](#burn-addresses), or an address the client's own policy trusts not to return it.
   For any other address it SHOULD NOT: nothing in a record shows who controls an address.
10. A total or a count of tips costs little to inflate
    ([Security Considerations](#security-considerations)). A client SHOULD NOT order comments, authors
    or communities by one. A client that wants a number that is costly to inflate SHOULD use the sum
    of the second fees rule 9 allows, per `chainId` and token, from chain-verified records.

## Rationale

**No contract on a chain.** The payment is an ordinary transfer, so the recipient holds the money
before anything is published, the community never holds it, and tipping works on any EVM chain a
community can read. The cost is that everything a contract would enforce is enforced by display: a
tip that skips the fee still reaches the recipient, and the community just does not record it.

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
one comment in one community. The suffix is valid ERC-8021, so existing indexers read it, and it is
compared as bytes so that no implementation needs a CBOR decoder.

**The tipper sends the transaction.** If any account could submit it, a relayer could append a suffix
the tipper never chose. The rule is strict on purpose: accepting other senders later would not
invalidate a tip that passes today, while the reverse is not true.

**A second fee with its own recipient.** The community fee goes to an address the owner chose, and
to the owner it costs nothing, so it puts no price on a tip the owner pays to itself. A fee paid to an
address the owner does not control does. Its recipient is in the token entry and not in an option of
its own because the right address depends on the token: destroying a token benefits that token's
holders, which may be the point for one token and of no use for another, where a community may
prefer a fund or a cause. It is a fee of its own and not a share of the community fee, so each is
computed from the tip alone and no rule is needed for rounding a split. It needs no contract: it is
one more transfer, found the way the community fee is.

**Burn addresses are named, other recipients are not.** Any client can recognize a burn address
without trusting anyone. Whether some other address returns what it receives is not something a
record or a chain can show, so that judgment is left to each client.

**The first matching transfer is the tip.** The claim names no token, so the rule that picks the
transfer is part of the contract. Otherwise two implementations could record different amounts for
one transaction.

**Chain verification is optional, and its absence is named.** Requiring every client to read every
chain would shut out clients with no endpoint. But a client that does not read the chain is trusting
the community, and saying so costs nothing. The two levels, and the rule on the word "verified", keep
a display from claiming more than the client checked.

**A client checks the record, not the rules.** A community changes its fee and its token list over
time. A client that applied today's options to an old tip would fail tips that were accepted
correctly.

**One version per BSIP.** A client that checks a tip applies the rules named in `contract`. A change
that would make a `tipping/v1` record mean something else therefore needs a new name, and a new name
gets its own specification.

## Backwards Compatibility

This BSIP adds an opt-in convention and changes no existing record.

- A client that does not implement it ignores the `tip` field of a comment update and the three
  options, as [BSIP-5](./bsip-5.md#fields) and [BSIP-3](./bsip-3.md#anti-spam-configuration) already
  allow.
- A comment published before a community configured the tipping challenge can carry its own `tip`
  member. Clients are unaffected because they read the comment update only.
- A wallet entry signed with a string older than [BSIP-22](./bsip-22.md#backwards-compatibility) is
  not a proven wallet. Its author signs a new proof before tipping or being tipped.
- The claim needs `challengeAnswers` to be a record keyed by challenge index
  ([BSIP-4](./bsip-4.md#the-exchange)). An implementation that sends a positional array cannot carry
  it.

## Reference Implementation

[`@bitsocial/tipping-challenge`](https://github.com/bitsocialnet/tipping-challenge), version 0.3.2, a
challenge for pkc-js. That version predates the [second fee](#the-second-fee) and does not implement
it. Its tests include an end-to-end run in which a community verifies tips paid on
a local chain. Its README covers what this BSIP leaves to the implementation: installation, the
private `rpcUrls` option, the checks made when settings are saved, state and logs.

## Security Considerations

**What a displayed tip proves.** A tip record is the community's statement. Wallet-checked, it proves
two addresses belong to two authors and nothing about money. Chain-verified, it proves a transaction that
the community cannot have invented: a native payment, or a `Transfer` event of the named token
contract, which is a payment when that contract is an honest token. Clients that do not read the chain should make their displays
match what they checked ([Displaying a tip](#displaying-a-tip)).

**A community can hide a tip.** It can decline to write a tip record, or remove one. The payment has
already been made and is not affected.

**A tip to yourself is cheap.** One person with two keys and two wallets passes every rule of
[Acceptance](#acceptance). Nothing in a transfer tells this apart from a tip between two people. What
it costs is gas, plus the community fee and the [second fee](#the-second-fee) when the community
charges them. The community's owner receives the community fee, so only the second fee costs the
owner anything, and only when the owner does not control `secondFee.to`. A community owner can also
accept a token it created. So a tip count or total says how much moved, not how many people valued a
comment, and it carries as much weight as the reader gives the community. A second fee paid to a
[burn address](#burn-addresses) costs everyone the same, the owner included, and a client can see
that in `secondFee.to`. A second fee paid to any other address costs only those who do not control
that address, and a record does not show who does.

**Reorganizations.** A tip accepted at a shallow depth can lose its transaction, and the record stays.
Only a client that reads the chain, at a depth it chose, is protected.

**The payment names the parent, not the reply.** The tipper signs the suffix, which names the parent
comment. The claim that links a payment to one reply is outside the signed comment. A community could
therefore attach a real payment to a different reply by the same tipper to the same parent. It cannot
attach it to another parent, another tipper or another community. This is accepted in `tipping/v1`.

**One transaction, one tip.** Rule 15 of [Acceptance](#acceptance) rests on the community's own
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

**Authors hidden by the community.** A community that replaces author identities
([BSIP-2](./bsip-2.md#pseudonymity)) serves comments without the author's wallets. Such a comment has
no proven wallet, so it cannot be tipped, and a tip paid by such an author is accepted but can never
be displayed. Tipping there works only between owners, admins and moderators, whose identities are
kept. The rule in [Offering a tip](#offering-a-tip) keeps a client from sending money into the second
case.

**Excused authors.** The tipping challenge does not run for an author the community excuses from it.
Their tip gets no record, which is why a client does not offer a tip to a user it knows is excused
([Offering a tip](#offering-a-tip)), and the check in
[A comment cannot carry `tip`](#a-comment-cannot-carry-tip) does not run for them, which is why
clients read the comment update only.

**Abuse and spam.** The tipping challenge is not an anti-spam measure: it passes every reply without a
claim. A claim cannot be replayed on another comment or community because of the binding, or on
another reply because of rule 15. A community SHOULD NOT treat a tip as proof of good behavior, since
a tip to yourself costs little.

**Privacy.** A tip links two author keys to two addresses on a public chain, with the amount and the
time. The suffix marks the transaction as a tip, and anyone who holds a comment's CID can hash it and
find the payments made for that comment, whether or not the reply was accepted or the record is still
shown. The claim itself is seen only by the community. A client that verifies against the chain tells
its endpoint which transactions it looks up, and so which threads its user reads.

**Resource cost.** Each claim makes the community read up to three transactions and their receipts from
an endpoint. The wallet checks of rules 5 and 6 need no network and come first, so a claim costs an
endpoint request only when it comes with valid proofs. The community's other challenges and its rate
limits apply as for any publication. A chain-verifying client pays the same reads for each tip it
checks and can cache the result by `chainId` and `txHash` once the block is final.

## Copyright

Copyright and related rights waived via [CC0](../LICENSE.md).
