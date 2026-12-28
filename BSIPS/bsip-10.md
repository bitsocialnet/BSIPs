---
bsip: 10
title: Names and Addresses
description: How authors and communities are addressed by public key or by crypto-domain name, and when a name counts as verified.
author: Tommaso Casaburi (@tomcasaburi), Rinse (@Rinse12)
discussions-to: https://github.com/bitsocialnet/BSIPs/issues/14
status: Draft
type: Standards Track
category: Core
created: 2026-10-23
requires: 2, 13
---

## Abstract

Every Bitsocial author and community has a **key address**: the libp2p PeerId of an Ed25519 public
key, written in base58btc (for example `12D3KooW…`). Either MAY also have a **name**, a crypto
domain such as `memes.bso` that resolves to a key address. This BSIP defines both
forms, the runtime value `address = name || publicKey`, which name fields go on the wire, the
normalized-form and exact name matching rules, the resolver interface and the `bitsocial` text record it
reads, the three-valued outcome of verifying a name, how a community moves to a new key
by repointing its name (key migration), how names in roles and challenge exclusions are matched to
authors, and caching and failure behavior.

## Motivation

Public keys are unforgeable but unreadable. Names are readable but, until resolved, are only claims:
anyone can sign a comment with `author.name` set to someone else's domain. Clients that do not share
one rule for when a name counts as an identity disagree in harmful ways. One client shows `bot.bso`
as verified while another shows an impostor; a community grants a moderator role to whoever typed a
moderator's name; a reader keeps trusting a community key its owner abandoned after a compromise.
[BSIP-2](./bsip-2.md) and [BSIP-3](./bsip-3.md) carry name fields; this BSIP defines what those
fields mean and how every implementation checks them.

## Specification

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT",
"RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as
described in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) and
[RFC 8174](https://www.rfc-editor.org/rfc/rfc8174).

### Terminology

- **Key address**: the string form of an Ed25519 public key, defined in
  [Key addresses](#key-addresses). It is also the key's IPNS name.
- **Name**: a string defined in [Names](#names), for example `memes.bso`.
- **Signer address**: the key address derived from a record's `signature.publicKey`.
- **Identity key** of a community: the key address readers address it by. For an ordinary community
  it is the signer address of its record; for a delegated community it is `anchor.publicKey`
  ([BSIP-11](./bsip-11.md)).
- **Resolver**: a component that maps a name to a key address ([Name resolution](#name-resolution)).

### Key addresses

A key address is derived from a 32-byte Ed25519 public key:

1. Encode the key as a libp2p `PublicKey` protobuf: the bytes `0x08 0x01 0x12 0x20` followed by the
   32 key bytes (36 bytes).
2. Wrap the result in an identity multihash: `0x00 0x24` followed by those 36 bytes (38 bytes).
3. Encode the 38 bytes in base58btc (the Bitcoin alphabet), with no multibase prefix.

The result is 52 characters long and starts with `12D3KooW`.

- Every wire field and configuration value that holds a key address, including `communityPublicKey`,
  `anchor.publicKey`, key-form `roles` keys, `exclude.publicKeys`, the `publicKey` of a community
  list entry ([BSIP-15](./bsip-15.md#entries)), and the key inside a name record, MUST use this
  base58btc form. The base36 and base32 CID encodings of the same key (`k51…`, `bafz…`) MUST NOT be
  used there, and a reader MUST treat a record that carries another form in such a field as
  invalid. Key addresses are compared as exact, case-sensitive strings, so a value in another
  encoding never matches.
- `signature.publicKey` and `encryption.publicKey` carry the raw key in base64
  ([BSIP-2](./bsip-2.md#signatures)), not a key address. An implementation that compares one of them
  with a key address MUST derive the key address first.

### Names

A **name** is any string that contains at least one `.` (U+002E). This is the only test that tells a
name from a key address: a key address never contains a `.`, and a string without one is never a
name. The part after the last `.` is the name's TLD.

- A name is valid only in its **normalized form**. The naming system of the name's TLD defines that
  form, and a resolver for the TLD computes it ([Resolver interface](#resolver-interface)). For
  `.bso` it is ENSIP-15 normalization ([ENSIP-15](https://docs.ens.domains/ensip/15)). A name is in
  normalized form when normalizing it returns it unchanged. Any other spelling, including one that
  normalization cannot process, is not a valid name.
- Only a resolver for a name's TLD can tell whether the name is in normalized form, so the rules in
  this list apply to a name for which the implementation has a resolver whose `canResolve` accepts
  it. For such a name: a client MUST refuse to sign a publication whose `author.name` is not in
  normalized form, and a client that relays an already signed publication MUST refuse to send it. A
  community node MUST reject such a publication before resolving anything. A community MUST NOT adopt
  such a name, and a client MUST refuse to load a community addressed by one.
- A name for which the implementation has no resolver is not tested: there is no definition of its
  normalized form to apply, so it is accepted unchecked. Such a name can never verify for that
  implementation (its outcome is **unknown**, [Verification outcomes](#verification-outcomes)). A
  community node that has no resolver for an `author.name` and verifies author names rejects the
  publication anyway, because the name cannot be verified; one that does not verify author names
  stores it, and readers that can resolve the TLD apply these rules when they verify it.
- A name is never rewritten into its normalized form: signatures cover the exact bytes. A client
  MAY show the normalized spelling to whoever typed a name, as the spelling to use.
- `author.name`, when present, MUST be a name. A community node MUST reject a publication whose
  `author.name` contains no `.`. A free-form label belongs in `author.displayName`
  ([BSIP-2](./bsip-2.md#authors)).
- A name designates exactly one key address at a time. Authors and communities are named through the
  same record ([Resolving `.bso` names](#resolving-bso-names)), so a name cannot
  serve as an author's name and a community's name at once.

### Name equivalence

Two names are the same only when their strings are identical. Implementations MUST compare the
exact strings in identity lists, community lookup, and stored-comment membership. No normalization
is applied before a comparison, and a comparison is never refused because a name is not in
normalized form: the [Names](#names) rules refuse such a name where it enters (a new publication, a
community name being adopted or loaded by name, an identity-list write), and a name already in a
signed record is compared as it is. So a comment whose `communityName` equals a community's
non-normalized `name` exactly still passes the [membership rules](#community-membership-of-comments).

Name matching is one step in authorization. A matching published name must also resolve to the
publication's signer ([Identity lists](#identity-lists)).

### Wire fields

The names and identity keys of authors and communities travel in these signed fields. (Names also
appear as entries in a community's identity lists; see [Identity lists](#identity-lists).)

| Object | Field | Presence | Value |
| --- | --- | --- | --- |
| Publication ([BSIP-2](./bsip-2.md#authors)) | `author.name` | OPTIONAL | The author's name. |
| Publication ([BSIP-2](./bsip-2.md#community-addressing)) | `communityName` | REQUIRED when the community has a name, else absent | The community's name. |
| Publication ([BSIP-2](./bsip-2.md#community-addressing)) | `communityPublicKey` | REQUIRED | The community's identity key. |
| Community record ([BSIP-3](./bsip-3.md#identity-and-addressing)) | `name` | OPTIONAL | The community's name. |
| Community record ([BSIP-11](./bsip-11.md)) | `anchor.publicKey` | Delegated communities only | The community's identity key. |

The following are **runtime-only**: they MUST NOT appear in a new wire object and MUST NOT be signed.

- On an author: `address`, `publicKey`, `shortAddress`, `nameResolved`. A community node MUST reject a
  publication whose `author` carries any of them, or carries `community` (that sub-object is set only
  by the community in comment updates, [BSIP-5](./bsip-5.md)).
- On a community: `address`, `publicKey`, `shortAddress`, `nameResolved`, `ipnsHops`. A reader MUST
  reject a community record that carries `shortAddress`, `nameResolved`, or `ipnsHops`
  ([BSIP-3](./bsip-3.md) lists the other reserved fields), and MUST reject one that carries
  `address`.

Example publication by a named author to a named community:

```jsonc
{
  "content": "Release notes are up.",
  "communityPublicKey": "12D3KooWNsF2eMrdw3YFPycAaFEvZ9Eq3ekhNL3vrAAfN6dAwXLp",
  "communityName": "news.bso",
  "author": { "name": "john.bso", "displayName": "John" },
  "timestamp": 1792713600,
  "protocolVersion": "1.0.0",
  "signature": {
    "type": "ed25519",
    "signature": "<base64>",
    "publicKey": "K78ZChw9hQ839Qj5DcmWUP/OSd+oFi/XIQHEjCmv8Zo",
    "signedPropertyNames": ["content", "communityPublicKey", "communityName", "author", "timestamp", "protocolVersion"]
  }
}
// signer address: 12D3KooWCm8hzun1TM8VqVowUqkE8CYsYAE6LzMCoXRsq8ZaYUEu
// author.address (runtime): "john.bso", verified only if john.bso resolves to the signer address
```

### Runtime addresses

```text
address = name || publicKey
```

- `author.address` is `author.name` when present, else the signer address. `author.publicKey` is the
  signer address.
- `community.address` is the name the client identified the community by, or its identity key when
  the client identified it by key. `community.publicKey` is the identity key.

A client fixes `address` when it first identifies an author or community. It MUST NOT change
`address` because a name failed to verify, and MUST NOT substitute the key address for an unverified
name; it reports the verification outcome separately
([Verification outcomes](#verification-outcomes)). `address` is a claim the publisher controls and
MUST NOT be used to decide identity or authority; use the signer address, or a name verified for that
signer.

### Community names on publications

These rules apply when a community node validates a new publication
([BSIP-4](./bsip-4.md)):

- `communityPublicKey` MUST be present and MUST equal the community's identity key (the anchor of a
  delegated community, [BSIP-11](./bsip-11.md)). The node MUST reject any other value.
- When the community has a name, `communityName` MUST be present and MUST be exactly the community's
  current name. When the community has no name, `communityName` MUST be absent. The node MUST reject
  a publication that violates either rule.
- A client that reached the community by its key MUST read the name from the verified community
  record before signing.

Both fields are signed, so a stored comment keeps the name and key it was signed with after the
community renames itself or migrates to a new key.

### Community membership of comments

A client that verifies a comment presented as belonging to a community MUST apply these rules, using
the community's currently verified record. The comment MUST carry `communityPublicKey`
([BSIP-2](./bsip-2.md#community-addressing)) in every case; the rules say when its value is compared.

1. If the record carries `anchor` ([BSIP-11](./bsip-11.md)), the comment's `communityPublicKey` MUST
   equal `anchor.publicKey`.
2. If the record carries `name` N, the comment's `communityName`, when present, MUST equal N exactly
   ([Name equivalence](#name-equivalence)). The value of `communityPublicKey` is not otherwise
   checked, so comments signed under the same name before a [key migration](#key-migration) stay
   valid.
3. If the record has no `name`, the comment's `communityPublicKey` MUST equal the identity key.

Clients MUST apply rules 1–3 to every comment in a community's pages and reply pages; a page with a
comment that fails is invalid. A client that loads a single comment by CID and associates it with a
community MUST reject it if rule 2 fails, and MAY also apply rules 1 and 3. A community node SHOULD
apply the same rules against its current record when it builds pages and counts, so that it never
publishes a comment readers reject.

Consequences after an address change (informative):

| Change | Comments signed before it | Still members afterwards |
| --- | --- | --- |
| key only → name `c.bso` | no `communityName` | yes |
| `n.bso` → `m.bso` | `communityName: "n.bso"` | no |
| `n.bso` → no name | `communityName: "n.bso"` | yes (rule 3 does not check names) |
| renamed back to `n.bso` | `communityName: "n.bso"` | yes again |

### Name resolution

#### Resolver interface

A resolver offers three operations:

- `canResolve(name) → boolean`: a pure, synchronous test, typically of the TLD. It MUST NOT perform
  I/O.
- `normalize(name) → name`: the normalized spelling of a name the resolver can resolve, as its
  naming system defines it. It is pure and synchronous, MUST NOT perform I/O, returns the name
  unchanged when it is already in normalized form, and fails when the name has no normalized
  spelling.
- `resolve(name) → { publicKey, …metadata } | none`: a lookup that returns the key the name's record
  designates, returns `none` when it obtained a definitive answer that no record exists, or fails
  with an error when it could not obtain an answer (network error, timeout, malformed response).

The resolver receives the name exactly as published. A resolver MUST NOT resolve a name that is not
in normalized form: it MUST NOT return the record of the normalized spelling for it, and SHOULD fail.
A client MAY configure several resolvers, for example one per chain provider. Resolution of a name
proceeds in configured order:

1. Skip every resolver whose `canResolve(name)` is false. If none remains, the outcome is
   **unsupported**.
2. Test the name with the `normalize` of every remaining resolver. If any of them returns a
   different spelling or fails, the outcome is **not normalized**, and no resolver is asked. A single
   resolver that rejects the spelling is enough, so the result does not depend on which resolver
   would have answered first.
3. Ask each remaining resolver in turn. The first one that returns a `publicKey` decides the result.
   An **invalid record** also ends the search. If the resolver returns `none` or the lookup
   fails without obtaining a record, record that outcome and try the next resolver.
4. If a key was returned, the outcome is **found(key)**. If the key is not a valid key address
   ([Key addresses](#key-addresses)), the outcome is **invalid record** instead.
5. Otherwise, if at least one resolver returned `none`, the outcome is **no record**.
6. Otherwise every resolver errored, and the outcome is **failed**. A timeout or abort is also
   **failed**.

A resolver that obtains a record with a malformed key MUST report **invalid record**. This
ends the search, even if the resolver signals the condition with an error. A provider timeout or
an unreadable transport response gives no such evidence about the record and falls under step 3.

**Implementation note.** Some resolver interfaces expose a malformed record and a failed lookup
as the same error. A caller using such an interface can continue to another resolver or end with
**failed**, yielding a different verdict. Implementers need a distinct result or error code for
an invalid record to preserve the ordering above.

#### Resolving `.bso` names

A `.bso` name is resolved by reading its **`bitsocial`** text record from the registry that
[BSIP-13](./bsip-13.md#resolving-bso-names) defines. The value read is then handled in these steps:

1. If the record is unset or empty, return `none`.
2. Otherwise parse the value: split it on `;` and trim whitespace around each segment. The first
   segment MUST be a key address, which becomes `publicKey`. Each later segment MUST have the form
   `key=value` with a non-empty key; the key `publicKey` is reserved and MUST NOT appear there. Other
   keys are metadata that this BSIP does not interpret, and readers MUST ignore keys they do not
   understand.
3. A non-empty value that does not parse MUST yield **invalid record** and end the search.
   The reader MUST NOT verify the name using a later resolver.

The same record serves authors and communities. Example text record for `news.bso`:

```text
key:   bitsocial
value: 12D3KooWNsF2eMrdw3YFPycAaFEvZ9Eq3ekhNL3vrAAfN6dAwXLp
```

A value MAY carry metadata segments, for example
`12D3KooWNsF2eMrdw3YFPycAaFEvZ9Eq3ekhNL3vrAAfN6dAwXLp;lang=en`.

A `.bso` resolver's `normalize` is ENSIP-15 normalization. ENSIP-15 follows the Unicode and emoji
tables, so a name that uses a character from a newer Unicode release fails to normalize with an older
implementation, and is then not a valid name for it. Implementations SHOULD keep their ENSIP-15
implementation current. Names under other TLDs MAY be supported
by other resolvers, with the normalization their naming systems define; this BSIP does not define
them.
[Name equivalence](#name-equivalence) applies independently of the resolver.

#### Verification outcomes

Verifying a name for a given key produces one of three outcomes:

- **verified**: the name designates that key.
- **refuted**: a resolver answered and the answer contradicts the claim. A name that is not in
  normalized form for a resolver the client has (the outcome **not normalized** of
  [Resolver interface](#resolver-interface)) is refuted without a lookup: that resolver's `normalize`
  is its answer, and it never resolves the name ([Names](#names)). The answer is
  definite, so it is not retried as an **unknown** outcome is.
- **unknown**: no answer was obtained. This is not an accusation.

A client MUST NOT present a name as an identity unless its outcome is **verified**. A client MUST NOT
present a **refuted** name as the author's or community's identity. An **unknown** outcome MUST NOT be
treated, displayed, or cached as **refuted**; the client SHOULD retry later
([Caching and retries](#caching-and-retries)). The outcome of verifying a name never makes a signed
record invalid: a comment whose `author.name` is refuted is still a valid comment by its signer.

#### Verifying an author name

For an author with name D and signer address S:

| Resolution outcome | Outcome |
| --- | --- |
| found(S) | verified |
| found(K), K ≠ S | refuted |
| not normalized, no record, invalid record | refuted |
| failed, unsupported | unknown |
| not attempted (for example, resolution disabled) | unknown |

A community node validating a new publication ([BSIP-4](./bsip-4.md)) that carries `author.name`
SHOULD verify it, with a cache no older than 30 minutes. A node that verifies it MUST reject the
publication unless the outcome is **verified**, and SHOULD state which case applied in the rejection
reason: the name is not in normalized form, the name has no record, the record is not a valid key,
the node has no resolver for the TLD, the node could not obtain an answer, or the name resolves to a
different key. A name that is not in normalized form for a resolver the node has is rejected before
any resolution ([Names](#names)), whether or not the node verifies names.

#### Verifying a community name

For a community with identity key K and name D, the outcome is computed from resolving D:

| Resolution outcome | Outcome | Effect |
| --- | --- | --- |
| found(K) | verified | none |
| found(M), M a non-identity key of the community's own verified delegation chain (its minter) | refuted | identity unchanged ([BSIP-11](./bsip-11.md)) |
| found(K′), any other K′ ≠ K, for a reader that loaded the community by name | verified for K′ | [key migration](#key-migration) to K′ |
| found(K′), any other K′ ≠ K, for a reader that loaded the community by key | refuted | identity and record kept |
| not normalized, no record, invalid record | refuted | identity and record kept |
| failed, unsupported | unknown | identity and record kept |

**Loading a community by name D.** The reader resolves D. Unless the outcome is found(N), the reader
cannot load the community; it MUST NOT retry after **unsupported** or **not normalized** and SHOULD
retry the other outcomes with backoff. It then fetches and verifies the record reachable from N
([BSIP-3](./bsip-3.md#signing), [BSIP-11](./bsip-11.md)) and MUST check the record against D:

- If the record has a `name`, it MUST be the same name as D. A reader that loaded `n.bso` and
  receives a record named `m.bso` MUST reject it; readers that loaded a community by name do not
  follow renames.
- If the record has no `name`, the reader MUST reject it.

It then classifies D against the record's identity key with the table above, and fetches later
records through the identity key rather than resolving D on every fetch. Each later record is checked
against D the same way. Rejecting a later record does not end the load: the reader keeps the last
record that claimed D, reports the rejection to the application, keeps updating, and accepts a later
record that claims D again. To follow the community under another name, or under none, the
application loads it again by that name or by its key.

**Loading a community by key.** The reader fetches and verifies the record under that key. A `name` in
the record is the owner's claim; the reader classifies it with the table above and MUST NOT let it
change `address`. A later record that changes or drops the name is accepted: the reader then presents
the record's name, or none, and discards the verification outcome it held for the previous name.

#### Key migration

A community **migrates** to a new identity key when its name, verified as in
[Verifying a community name](#verifying-a-community-name), now resolves to a key address K′ that
differs from the identity key K the reader holds and is not a non-identity key of the community's own
verified chain. There is no in-band announcement: the name record is the announcement. The owner
migrates by setting the name's record to K′ and publishing community records under K′ with the same
`name`.

A reader that detects a migration MUST:

1. discard every community record, page, and comment update obtained under K, and every result of a
   fetch under K that completes afterwards, since K may be compromised;
2. take K′ as the identity key, mark the name **verified**, and keep `address` unchanged;
3. fetch and verify the record under K′ from scratch, with no fallback to K if that fails;
4. use K′ as `communityPublicKey` on every new publication; and
5. notify the application, identifying K and K′.

Only a reader that loaded the community by name migrates. A reader that loaded it by key never
does: if the record's `name` resolves to a different key, the name is **refuted** and the reader
keeps the key, because anyone can publish a record claiming a name they do not hold. A community
without a name cannot migrate; its identity is its key, which cannot be changed in band
([BSIP-9](./bsip-9.md#renaming)). Rotating the minter of a delegated community is not a migration
([BSIP-11](./bsip-11.md)).

#### Identity lists

A community configures identities in its `roles` keys ([BSIP-3](./bsip-3.md)), in challenge
`exclude.publicKeys` and `exclude.names`, and in allow and deny lists. A community node MUST reject a
write to an identity list if it contains a name that is not in normalized form ([Names](#names)),
for every name the node has a resolver for. The rule applies only to the lists in the write. A
community can load existing lists as stored.

A community node MUST also reject a write to an identity list if it contains a key-form string (no
`.`) that is not a key address in base58btc form ([Key addresses](#key-addresses)); a record that
carried such a string would be invalid for every reader.

Any implementation that decides whether a configured identity string refers to a publication's
author MUST use this rule:

- A key-form string (no `.`) matches if and only if it equals the publication's signer address.
- A name-form string matches if and only if the publication carries `author.name`, the configured
  string exactly equals `author.name` ([Name equivalence](#name-equivalence)), and the published
  `author.name` resolves to the signer address. This resolution MUST bypass cached results.
- `author.address` MUST NOT be used.

A name that is not **verified** for the signer does not match. Implementations SHOULD compare
key-form strings before resolving any name, so that an author listed by key is never delayed by, or
dependent on, a resolver. When a decision is taken after a delay, such as after an interactive
challenge answer ([BSIP-4](./bsip-4.md)), the name SHOULD be resolved again at decision time. Clients
that display role membership SHOULD apply the same rule.

#### Caching and retries

Implementations MAY cache resolution results. A cache entry MUST be keyed by the name and by the
resolver (and its provider) that produced it. Only **found** results SHOULD be stored persistently;
**no record**, **invalid record**, and **failed** results SHOULD NOT be. Callers choose a maximum age
per purpose; the RECOMMENDED values are:

| Purpose | Maximum age |
| --- | --- |
| Matching identity lists; checking a moderator's role; assigning a role | 0 (no cache) |
| Validating the `author.name` of an incoming publication | 30 minutes |
| An owner checking a new community name before adopting it | 10 minutes |
| Loading a community by name; re-verifying a displayed community name | 1 hour |
| Verifying author names for display | 1 hour |

A displayed outcome MUST lapse so that a name transferred to someone else stops reading as verified:
a **verified** outcome SHOULD be re-derived at least every hour, and a **refuted** outcome SHOULD be
re-derived after 60 seconds, since a missing or malformed record is also what a correctly owned name
looks like while its owner is configuring it. A **refuted** outcome that came from **not normalized**
is computed locally, so it is re-derived only when the resolver implementation or configuration
changes. After an **unknown** outcome, a client SHOULD wait at least 10 seconds before asking again,
and SHOULD NOT start a new resolution of a name while one is in flight. A client MUST NOT retry a
name whose outcome is **unsupported** or **not normalized** until its resolver implementation or
configuration changes.

#### Failure behavior

- A name that cannot be verified never changes `address` and never invalidates a signed record.
- Loading a community by name fails when resolution does not return found; see
  [Verifying a community name](#verifying-a-community-name) for which failures are retried.
- A community node that rejects a publication for an author-name failure does so through the
  challenge exchange ([BSIP-4](./bsip-4.md)), with the reason in `CHALLENGEVERIFICATION`.
- A client that delegates resolution to a trusted intermediary, such as an RPC server, receives that
  intermediary's outcome and inherits its trust ([Security Considerations](#security-considerations)).

## Test Vectors

The [name vectors](../assets/bsip-10/name-vectors.json) follow the author with the Alice key
from [BSIP-2's signature vectors](../assets/bsip-2/signature-vectors.json). Each example starts
with an empty cache. It specifies the spelling supplied to each resolver, the answers in
configured order, the number of lookups, the resolution outcome and the author's verification
outcome.

In particular, an empty record followed by Alice's key verifies the claim. A malformed record
followed by that same key refutes it after one lookup. Two timeouts leave it unknown. If even
one capable resolver would change the spelling, the claim is refuted before any lookup.

The file includes normalization examples for `.bso`, including a capital letter, a decomposed
accent and an empty label. The offline checks take those normalization results as inputs.

## Rationale

- **`address` is derived, never stored.** Keeping `address` off the wire means a signature never
  covers a value the signer cannot prove. Keeping it fixed after a failed verification, and reporting
  the outcome separately, lets a client show "`john.bso` (unverified)" instead of silently swapping
  identities, which would make the same comment display under different authors in different clients.
- **Three outcomes, not two.** "Refuted" is an accusation that the claimant is an impostor. A resolver
  outage, a timeout, or a TLD a client cannot resolve must not produce that accusation, and must
  remain retryable. A short lifetime for refuted outcomes covers names whose owners are still
  configuring them.
- **One spelling on the wire.** Signatures cover exact bytes, and a naming system normalizes a name
  before it looks it up. If a spelling that normalization changes could verify, one name would
  verify under several spellings, and a ban or list entry written for one spelling would not match
  the others: the owner of a banned name could point it at a new key, change one character, and keep
  publishing under a name that looks the same. Accepting only the normalized form, and never
  resolving another spelling, keeps one spelling per name with plain string comparison. Applying the
  rule to new list entries gives owners immediate feedback when a spelling cannot match a signed
  name.
- **A failed normalization is not a lookup failure.** `normalize` is local and deterministic for a
  given implementation, so a name it cannot process is invalid for that implementation, not
  **unknown**: retrying cannot change the answer. The cost is that an implementation with outdated
  Unicode tables refuses a name that uses a newer character until it is updated, which is why
  implementations should keep ENSIP-15 current instead of this BSIP pinning a version.
- **The naming system defines the form.** The resolver for a TLD computes the normalized form, so
  clients carry no normalization of their own, and a TLD whose naming system normalizes differently
  needs no change to this BSIP. The cost is that an implementation without a resolver for a TLD
  cannot test that TLD's names at all, not even for ASCII case. Such a name never verifies for it, so
  it gains nothing from an unchecked spelling, and every implementation that can verify the name
  applies the full rule.
- **One text record for authors and communities.** A single `bitsocial` key keeps the record format
  and the resolver interface independent of what is being named.
- **Identity follows the name.** Letting a name move a community to a new key gives owners a recovery
  path from key compromise without a registrar or a new address. The price is that the name's
  controller is part of the community's trust base.
- **Exact membership.** The same comparison applies at publication time and when a stored comment
  carries a name. A rename changes which signed names qualify on its pages.

## Backwards Compatibility

- The normalized-form rule applies to new publications, communities created, edited, or loaded by
  name, and identity lists being saved. Legacy list entries that are not in normalized form can
  remain stored and match no valid published name. Owners should verify the intended identity and
  update the spelling when they next edit the list. A legacy name-form `roles` key is the exception:
  an edit over pubsub merges into the stored roles and cannot remove an entry, and the merged map is
  checked as a whole ([BSIP-9, Applying an edit](./bsip-9.md#applying-an-edit)), so such a key blocks
  every `roles` edit over pubsub until the node operator removes it locally.
- Records signed before the rule remain valid records, and membership compares their names as they
  are ([Name equivalence](#name-equivalence)). A name in them that is not in normalized form is never
  resolved by a reader that has a resolver for its TLD, so for a reader that verifies it, it is
  **refuted**; for a reader with no resolver for the TLD, or one that does not attempt verification,
  it is **unknown**, as any name it does not verify is.
- Records signed before `communityName` became required lack it; the membership rules accept them.

## Reference Implementation

Non-normative. [pkc-js](https://github.com/pkcprotocol/pkc-js) tests the normalized form with the
resolver's `normalize` in `src/name-normalization.ts`, orchestrates and caches resolvers in
`src/clients/base-client-manager.ts`, verifies community names and migrates keys in
`src/community/community-client-manager.ts`, and matches identity lists in
`src/runtime/node/community/local-community/author-identity.ts`. Current `.bso` resolution is
implemented by [bso-resolver](https://github.com/bitsocialnet/bso-resolver), whose `normalize` is
ENSIP-15 normalization and whose `resolve` fails for a name that is not in normalized form, as
specified in
[BSIP-13](./bsip-13.md).

## Security Considerations

- **Impersonation.** `author.name` and a community record's `name` are unauthenticated claims until
  resolved. A client that displays a name as an identity without a **verified** outcome lets anyone
  impersonate anyone. A community node that skips author-name verification stores impostor names;
  readers must still verify them.
- **Look-alike names.** The normalized-form rule removes spellings that normalization maps to the
  same name: case variants in every script, ignored characters such as the soft hyphen (U+00AD), and
  compatibility forms such as fullwidth letters. Unicode confusables (Cyrillic `а` for Latin `a`, for
  example) normalize to different names and remain possible. Clients SHOULD flag names that mix
  scripts or contain confusable characters, and MUST NOT extend equivalence beyond
  [Name equivalence](#name-equivalence). A **verified** outcome proves control of the exact name
  resolved, not of the name the user believes they are reading.
- **Normalization.** A naming system normalizes a lookup. Refusing to resolve any other spelling,
  and requiring the normalized form on the wire and in new list entries, keeps that normalization out
  of identity comparisons.
- **Authorization.** An exact identity-list match also requires a fresh resolution of the
  published `author.name` to the publication's signer address.
- **Resolver trust.** A resolver, chain provider, or RPC server that lies can make any name verify for
  any key. Because the first returned key wins, one dishonest provider early in the configured order
  decides the outcome. Clients SHOULD use providers they trust or run their own node, and MAY query
  several providers and treat disagreement as **unknown**. Clients that delegate resolution to an RPC
  server trust that server completely for names.
- **Stale and rolled-back resolutions.** A cached result can outlive a transfer of the name. The
  lifetimes in [Caching and retries](#caching-and-retries) bound the window; decisions that grant
  authority bypass the cache. A provider serving an old chain state can roll a name back to a
  previous key; this is a resolver-trust problem and is mitigated the same way.
- **Key compromise and migration hijack.** Key migration is a community's recovery path from key
  compromise for readers that loaded it by name, and it is also an attack path: whoever controls the
  name record controls where those readers migrate. An expired or transferred name can be
  re-registered by an attacker, who can then migrate every such reader to a key they hold. Community
  owners SHOULD keep their names registered and their name-owner keys secure. Readers discard all
  data from the old key on migration, so an attacker holding a compromised old key cannot keep
  feeding migrated readers. A reader that loaded the community by key never migrates, so it keeps
  following a compromised key until it is given the name or the new key address. Such readers, and
  all readers of a community without a name, have no recovery path short of a new address.
- **Denial of service.** Every displayed name costs a lookup. The retry floors, the in-flight limit,
  and skipping unsupported TLDs keep a resolver outage or a page full of attacker-chosen names from
  turning into unbounded lookups.
- **Privacy.** Resolution reveals to the resolver's provider which names a client is interested in.
  Clients that care SHOULD use their own node or a provider they trust.

## Copyright

Copyright and related rights waived via [CC0](../LICENSE.md).
