---
bsip: 27
title: Community Queries
description: A signed publication that asks a community for private data, answered in the challenge verification, encrypted to a single-use key.
author: Rinse (@Rinse12)
discussions-to: https://github.com/bitsocialnet/BSIPs/issues/97
status: Draft
type: Standards Track
category: Core
created: 2026-12-14
requires: 2, 3, 4, 8
---

## Abstract

A **community query** lets a key read data that a community does not publish. The key signs a
`communityQuery` publication that names one query and sends it through the challenge
exchange ([BSIP-4](./bsip-4.md)). The community authorizes the signer for that query, stores nothing,
and answers inside the `CHALLENGEVERIFICATION`. The answer is encrypted a second time, to a key the
client makes for that one query, so that a party that only runs the exchange can neither read it nor
pass off an earlier answer in its place. This BSIP
defines the publication, how a community validates and answers it, how the answer is encrypted, and
how a community record advertises the queries it answers. It defines no query itself: each query
name is specified by its own BSIP.

## Motivation

Everything a community serves is either in its public record ([BSIP-3](./bsip-3.md)) or returned
once, in the verification of a publication. There is no way to read anything else. Some data should
reach only certain keys: the comments a community is holding for approval, for example, are the ones
most likely to break its rules, and publishing them serves them to everyone unmoderated.

The challenge exchange already has what a private read needs. The request is signed, so the community
knows who is asking and can match the key against its `roles`. It runs through the community's
challenges, which rate-limit it. The reply is encrypted to the requester. Reusing it means clients and
communities need no second authenticated channel. Independent implementations must agree on the
request, on who may read an answer, and on how a community says what it answers, or a query accepted
by one community would mean something else at another.

## Specification

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT",
"RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as
described in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) and
[RFC 8174](https://www.rfc-editor.org/rfc/rfc8174).

### Overview

1. A client reads the community record's `queries` to learn which queries the community answers.
2. It signs a `communityQuery` and publishes it to the community under the `communityQuery` key of
   an encrypted `CHALLENGEREQUEST` ([BSIP-4](./bsip-4.md)).
3. The community applies the common acceptance rules
   ([BSIP-4, Publication acceptance](./bsip-4.md#publication-acceptance)) and validates the query. A community query targets no comment, so BSIP-4's checks on a targeted comment do
   not apply.
4. The community runs its challenges as for any publication.
5. The community answers the query and sends a `CHALLENGEVERIFICATION` whose `encrypted` payload
   holds the answer, encrypted to the key the query carries in `encryption`.

A community stores nothing about a query. Reading again means publishing a new one.

### Fields

A `communityQuery` publication is a JSON object with:

- `query` — REQUIRED. The one query this publication asks, an object with:
  - `name` — REQUIRED. A non-empty string, the **query name**.
  - `options` — OPTIONAL. An object of options for that query. Empty objects are removed from a
    publication before it is signed, so a query without options carries no `options`, and a
    community MUST treat an absent `options` as no options.

  `query` MUST NOT carry any other field. A publication asks exactly one query; a client that needs
  the answers to two queries publishes two.
- `encryption` — REQUIRED. The key the community encrypts its answer to, an object with the shape of
  a community record's `encryption` ([BSIP-3](./bsip-3.md#the-community-record)):
  - `type` — REQUIRED. A non-empty string, the encryption scheme. The only scheme this BSIP defines
    is `"ed25519-aes-gcm"` ([BSIP-4, Encryption](./bsip-4.md#encryption)).
  - `publicKey` — REQUIRED. A 32-byte Ed25519 public key as standard base64 without padding, the
    **query key** (see [The query key](#the-query-key)).

and the [common publication fields](./bsip-2.md#common-publication-fields): `timestamp`,
`protocolVersion`, and `signature` (REQUIRED), `author` (OPTIONAL), and `communityPublicKey` and
`communityName` ([BSIP-2, Community addressing](./bsip-2.md#community-addressing)).

The publication is signed following [BSIP-2, Signatures](./bsip-2.md#signatures). Every top-level
field other than `signature` MUST be listed in `signedPropertyNames`. pkc-js lists the present fields
in this order: `author`, `communityPublicKey`, `communityName`, `protocolVersion`, `timestamp`,
`query`, `encryption`. Verifiers MUST NOT depend on the order.

A query name and the meaning of its options and of its answer are defined by the BSIP that specifies
that query. A query is always named: there is no way to ask for a field of the community by path.
The `modQueue` query is defined in [BSIP-28](./bsip-28.md).

Example community query:

```jsonc
{
  "query": { "name": "modQueue" },
  "encryption": { "type": "ed25519-aes-gcm", "publicKey": "<base64, 32 bytes>" },
  "communityPublicKey": "12D3KooWBexQF4qDvyaxDgK4r2qPNk5z8s9b1eU5z2bnR6dExamPLe",
  "communityName": "jokes.bso",
  "timestamp": 1797242400,
  "protocolVersion": "1.0.0",
  "signature": {
    "type": "ed25519",
    "signature": "<base64>",
    "publicKey": "<base64, 32 bytes>",
    "signedPropertyNames": ["communityPublicKey", "communityName", "protocolVersion", "timestamp", "query", "encryption"]
  }
}
```

### The query key

The query key is a key pair the client makes for one query. Its public half is `encryption.publicKey`,
signed into the query. Its private half is what decrypts the answer.

A client:

- MUST generate a new Ed25519 key pair for every `communityQuery`, from a cryptographically secure
  generator, and MUST NOT use a query key for a second query or for anything else;
- MUST NOT use as the query key the key that signs the query, or any other long-lived key;
- MUST keep the private half to itself. A client that publishes through a node
  ([Through a node](#through-a-node)) MUST NOT give it to the node; and
- SHOULD discard the private half once the query is answered or abandoned.

The key that signs the query says who is asking and decrypts nothing. A community cannot tell
whether a query key is new, and is not required to try.

### Advertising queries

A community record ([BSIP-3](./bsip-3.md#the-community-record)) MAY carry:

- `queries` — an object mapping the name of each query the community answers to an object of public
  information about it. The fields of that object are defined by the BSIP that specifies the query.

`queries` is signed like every other field of the record. A community MUST NOT list a query it does
not answer, and SHOULD list every query it answers. A record without `queries` answers none. Readers
MUST ignore query names and fields they do not know.

A client SHOULD NOT send a query the record does not list, and SHOULD use the public information the
record gives, such as which roles may ask, to avoid sending a query that will be refused.

### Validation

A community MUST reject a `communityQuery` that fails the common acceptance rules of
[BSIP-4](./bsip-4.md#publication-acceptance), and MUST also reject it when:

1. **It carries a reserved top-level field**: `challengeAnswers`, `challengeCommentCids`,
   `shortCommunityAddress`, `communityAddress`, `state`, `publishingState`, `signer`, `clients`,
   `nameResolved`, or `result`.
2. **It names a query the community does not answer.**
3. **Its signer is not allowed to ask its query**, under the authorization rule of the BSIP
   that specifies that query. Where a query is restricted to roles, roles are matched as in
   [BSIP-8, Role matching](./bsip-8.md#role-matching).
4. **It has no `encryption`, or its `encryption.type` is a scheme the community does not
   implement.** A community never answers a query in any other way than encrypted to the query key.

The `reason` of a refusal under rule 2 or 3 SHOULD identify the query. pkc-js ends the reason with `: <queryName>`, for example
`CommunityQuery asks a query this community does not answer: modQueue`.

Validation happens before any challenge is sent, so a request that will be refused costs the
community one decryption and one signature check. A community MUST apply rules 2 and 3 again
immediately before answering: an interactive challenge can hold the exchange open for minutes, and a
role removed in the meantime MUST NOT be answered.

A refused query is answered with `challengeSuccess: false` and a `reason`, and no `encrypted`
payload.

### Challenges

A community query passes through the community's challenges like any other publication. The exclude
item `publicationType` ([BSIP-3, Anti-spam configuration](./bsip-3.md#anti-spam-configuration)) has
one more key:

- `communityQuery` — boolean; the item matches when the publication is a community query.

A challenge's `pendingApproval` has no effect on a community query.

### The answer

On success the `CHALLENGEVERIFICATION` carries `encrypted` ([BSIP-4](./bsip-4.md#encryption)), which
decrypts with the exchange key to:

```jsonc
{
  "queryResult": {
    "ciphertext": "<base64>",
    "iv": "<base64>",
    "tag": "<base64>",
    "type": "ed25519-aes-gcm"
  }
}
```

`queryResult` is a second encrypted value. Because it is carried inside JSON, its binary fields are
strings: standard base64 ([RFC 4648, section 4](https://www.rfc-editor.org/rfc/rfc4648#section-4))
**without padding**.

`queryResult` is encrypted with the `ed25519-aes-gcm` scheme of
[BSIP-4, Encryption](./bsip-4.md#encryption), where:

- the sender is the community key, the key that signs the `CHALLENGEVERIFICATION`; and
- the recipient is the query key, the `encryption.publicKey` of the `communityQuery`.

The recipient is therefore neither the exchange key that signed the `CHALLENGEREQUEST` nor the key
that signed the query. A community MUST NOT send the answer of a query outside `queryResult`, and
MUST NOT encrypt `queryResult` to any other key.

The client decrypts `queryResult` with the private half of the query key and the public key that
signed the `CHALLENGEVERIFICATION`. A client that runs the exchange itself has verified that
message against the community record, like every verification
([BSIP-4](./bsip-4.md)): the signing key is the `encryption.publicKey` of the record, which for a
delegated community is not the key the community is addressed by. A client that publishes through a
node holds no record and relies on the node for the answer, as it does for everything it reads
([BSIP-17](./bsip-17.md)). The plaintext is a JSON object, the answer to the query that was asked.
Its fields are defined by the BSIP that specifies that query. For example, for `modQueue`:

```jsonc
{ "stateId": "p7Xq2mE4vT9sKc1LhR8dZw" }
```

A client MUST treat a verification whose `queryResult` it cannot decrypt with the key of the query
it published, or whose plaintext is not a JSON object, as a failed query. An answer to an earlier
query does not decrypt, which is how a client tells that an answer belongs to its query. Readers MUST ignore answer fields they do not know.

### Through a node

A client that publishes through a node ([BSIP-17](./bsip-17.md#publishing)) signs the
`communityQuery` itself and hands it to the node with:

- `publishCommunityQuery` — takes the decrypted payload of a `CHALLENGEREQUEST` whose publication is
  under the `communityQuery` key. Its notifications use the name
  `publishCommunityQueryNotification` and the same events as the other publish methods.

The node runs the exchange with its own exchange key and decrypts the outer payload. It MUST relay
`queryResult` to the client unchanged in the `challengeverification` event. The node does not
hold the private half of the query key and cannot decrypt it. The client decrypts `queryResult` itself.

## Rationale

- **A publication, though nothing is published.** A query is a read, and the community stores
  nothing. It is still shaped as a publication because the exchange gives it, with no new mechanism,
  a signature to authorize against `roles`, name resolution for role keys, challenges for rate
  limiting, and an encrypted reply.
- **Named queries.** A general getter over the community's fields would need a rule for every field,
  including private challenge configuration. A name has one meaning and one authorization rule,
  written down once.
- **One query per publication.** A request that carried several queries would need a rule for
  duplicate names, per-query errors for a request that is half answered, and a bound on the combined
  size of the answers. It would also leave a community no single name to challenge or rate-limit by.
  Queries change on different occasions, so a client rarely needs two at once, and a second exchange
  is cheap for a key the community already excuses from challenges. Several queries in one request
  can be added later as a new field without changing this one.
- **Encrypted a second time.** The verification is already encrypted, but to the exchange key. A
  client that publishes through a node does not hold that key: the node does, and would read every
  answer it relays. Encrypting the answer to a key only the client holds keeps it with the party the
  community authorized, at the cost of one more small encryption per reply.
- **A key per query, not the key that signed it.** The signing key would also keep a node from
  reading the answer, but it never changes. A client behind a node verifies nothing about the
  exchange, and the node chooses the exchange key and so the `challengeRequestId`: a node could
  answer a query with a `queryResult` it kept from an earlier one, and it would decrypt. Binding the
  answer to the request by an identifier the node chose would not help. A key made for one query
  does: an earlier answer was encrypted to a key that no longer exists. It also means a signing key
  obtained later opens no recorded answer, and that a signing key only ever signs, so a signer that
  cannot decrypt can still ask. The key is signed into the query, so the answer still goes only to
  the party the community authorized.
- **`encryption` is an object with a `type`.** It is the shape a community record already uses to
  say which key to encrypt to, and it leaves room for another scheme without a new field.
- **A named object with optional `options`.** A query has one type, whether or not it takes options.
  `name` is always present, so the object is never empty and is not stripped before signing, which a
  map from query name to an empty options object would be.
- **Advertised in the record.** Without it a client learns what a community answers by being
  refused. The same field carries each query's public details, so later queries need no new record
  fields.

## Backwards Compatibility

- A community that does not implement community queries rejects the request, because its
  `CHALLENGEREQUEST` carries no publication it knows. A client SHOULD treat a community whose record
  has no `queries` as answering none.
- `queries` in the community record and `communityQuery` in `publicationType` are new optional
  fields. Older readers parse records loosely and ignore them.
- A node that does not implement `publishCommunityQuery` answers it as an unknown method
  ([BSIP-17](./bsip-17.md#compatibility)).

## Reference Implementation

pkc-js implements this BSIP: `pkc.createCommunityQuery({ signer, query })` on the client, with the
answer on the instance's `result` once the verification arrives, and the validation and answering
in the community node.

## Security Considerations

- **Authorization bypass.** A query restricted to roles is authorized only through
  [BSIP-8, Role matching](./bsip-8.md#role-matching), against the key that signed the query.
  Accepting a claimed `author.name` without resolving it would hand private data to anyone.
- **Stale authorization.** The signer is checked when the request is validated and again before it
  is answered. Without the second check, a key whose role was removed while it was solving a
  challenge would still be answered.
- **Who can read an answer.** The outer payload is readable by whoever holds the exchange key, which
  for a client behind a node is the node. Only `queryResult` is private to the client. A community
  that put an answer anywhere else in the verification would expose it to that node.
- **Recorded exchanges.** `queryResult` is encrypted with the community key as the sender and a
  single-use key as the recipient, like the rest of the exchange. Someone who records it, which a
  relaying node can, and later obtains the community's private key, or breaks the key agreement, can
  decrypt it. This is the exposure every challenge exchange has, and the second layer does not
  reduce it. The key that signed the query opens nothing, also when it is obtained later. A client
  that kept the private half of a query key, or reused one, gives up that protection for the answers
  it covers.
- **Replayed answers.** A node could hand a client the `queryResult` of an earlier query. It does
  not decrypt with the key of the new query, so the client sees a failed query and not an old
  answer. A node can still withhold an answer, or serve an old community record, as it can for
  everything else it relays.
- **Forged answers.** A node sees the query key, which is signed into the query, and hands its
  client the verification. It can encrypt an answer of its own to the query key under a key of its
  own, and its client reads it as the community's: a client behind a node holds no community record
  to check the signer against. This is the trust such a client already places in its node, which
  can as well serve it a made up community, page or comment. A client that runs the exchange itself
  is not exposed: it accepts a verification only from the key of the record it verified.
- **Replayed requests.** A recorded `CHALLENGEREQUEST` can be sent again within the timestamp
  window. The community answers it again, encrypted to the query key it carries, whose private half
  the replayer does not hold, so a replayer learns nothing. It does cost the community the work of
  answering, which the community's challenges and rate limits bound.
- **Privacy and metadata.** A query reveals to pubsub observers that an exchange took place with the
  community, and its timing, but not its type or content. A node that relays a query learns that its
  client asked, and when. Role keys are public in the record, so a query does not reveal a role that
  was hidden.
- **Abuse and resource cost.** A refused query costs the community one decryption and one signature
  check, and where a role is named by a domain, one name resolution. An accepted one costs whatever
  its answer takes to produce, which the BSIP defining the query bounds. A community SHOULD rate-limit
  queries per signer.
- **What may become a query.** A query MUST NOT return private challenge configuration, such as
  answers or allowlists, or key material of the community. A BSIP that defines a query states who may
  ask it and what it can reveal.

## Copyright

Copyright and related rights waived via [CC0](../LICENSE.md).
