---
bsip: 28
title: Private Moderation Queue
description: The modQueue community query, which serves the comments held for approval to role holders as encrypted pages.
author: Rinse (@Rinse12)
discussions-to: https://github.com/bitsocialnet/BSIPs/issues/97
status: Draft
type: Standards Track
category: Core
created: 2026-12-14
requires: 3, 4, 5, 8, 27
---

## Abstract

A community that holds comments for moderator approval can keep that queue **private**. It then
publishes no `modQueue` in its record ([BSIP-3](./bsip-3.md#moderation-queue)). Instead the record
says which roles may read the queue and carries a random `stateId` that changes whenever the queue
does. A role holder reads the queue with the `modQueue` community query
([BSIP-27](./bsip-27.md)). The community answers with the CID of pages
stored encrypted with AES-256-GCM and the key that opens them. This BSIP defines the record fields,
the query and its answer, the encrypted page format, and how a client decides when to ask again.

## Motivation

[BSIP-3](./bsip-3.md#moderation-queue) publishes the moderation queue in the community record, as
pages anyone can fetch. A queue holds the comments a challenge chose not to publish, which makes
them the comments most likely to break the community's rules. A public queue serves exactly those,
signed and in plaintext, from the community's own node, and any client can render it as an
unmoderated feed. The hold does not hold.

A public queue also rules out features that put sensitive content in it. A report of a comment, for
example, can be a reply that the community routes to the queue: public, it would name the reporter
next to the comment they reported and publish whatever the report says about its target.

Moderators are usually remote. They read the community as any client does, so the queue has to reach
them through the protocol, to them only, and without requiring them to stay connected to the
community's node.

## Specification

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT",
"RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as
described in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) and
[RFC 8174](https://www.rfc-editor.org/rfc/rfc8174).

### Overview

1. The community record carries `queries.modQueue` with `roles` and `stateId`, and no `modQueue`.
2. A client holding a key with one of those roles publishes a community query for `modQueue`.
3. The community answers with the `stateId` of the queue as it stands, and, unless the queue is
   empty, the CID of its first encrypted page and the key.
4. The client fetches each page by CID, decrypts it, and verifies it.
5. The client remembers the `stateId` of the answer and the one the record showed when it asked,
   and asks again only when the record shows neither (see [State](#state)).

A community's moderation queue is either public, as in [BSIP-3](./bsip-3.md#moderation-queue), or
private, as defined here. It is never both.

### Record fields

A community with a private moderation queue MUST publish, in its record's `queries`
([BSIP-27, Advertising queries](./bsip-27.md#advertising-queries)):

- `modQueue` — an object with:
  - `roles` — REQUIRED. A non-empty array of role strings ([BSIP-3, Roles](./bsip-3.md#roles)). A
    signer holding any one of them may ask. The strings are not limited to `owner`, `admin`, and
    `moderator`: a community MAY list a role of its own.
  - `stateId` — REQUIRED. A non-empty string, opaque to readers (see [State](#state)).

A record that carries `queries.modQueue` MUST NOT carry `modQueue`. A record that carries neither has
an empty public queue.

Example, as part of a community record:

```jsonc
{
  "queries": {
    "modQueue": { "roles": ["owner", "admin", "moderator"], "stateId": "p7Xq2mE4vT9sKc1LhR8dZw" }
  }
}
```

### The query

The query name is `modQueue`. It has no options, so the request carries
`"query": { "name": "modQueue" }` ([BSIP-27, Fields](./bsip-27.md#fields)).

Authorization: the signer of the `communityQuery` MUST hold one of the roles in
`queries.modQueue.roles`, where "holds" is as defined in
[BSIP-8, Role matching](./bsip-8.md#role-matching). Any role string listed there authorizes this
query, including one other than `owner`, `admin`, and `moderator`. Being listed grants that role
nothing else: BSIP-8's rule that only those three roles grant authority still decides who may
moderate. Authority comes only from the community's `roles`: the key that signs the community record has no implicit
role, and neither does whoever operates the node. A community whose `roles` grants none of the listed
roles has a queue no one can read.

A community whose queue is public does not answer `modQueue` and MUST refuse a request that names it.

### The answer

The answer to `modQueue` is an object with:

- `stateId` — REQUIRED. The `stateId` of the queue state this answer describes (see [State](#state)).
- `pageCids` — an object mapping a sort name to the CID of the first encrypted page of that sort.
  The only sort is `pendingApproval`. Present exactly when the queue is not empty.
- `key` — the 32-byte key of the pages, as standard base64
  ([RFC 4648, section 4](https://www.rfc-editor.org/rfc/rfc4648#section-4)) without padding. Present
  exactly when `pageCids` is.

```jsonc
{
  "stateId": "p7Xq2mE4vT9sKc1LhR8dZw",
  "pageCids": { "pendingApproval": "QmYHzA8euDgUpNy3fh7JRwpPwt6jCgF35YTutYkyGGyr8f" },
  "key": "k9Yb1r0QmJ2sT8uVwX3yZ4aB5cD6eF7gH8iJ9kL0mN4"
}
```

For an empty queue the answer is `{ "stateId": "<stateId>" }`.

A community MUST give every signer who asks while a state stands the same `stateId`. It SHOULD give
them the same pages and key, so that the queue is encrypted once per state.

### State

A **state** of the queue is the content of its pages, which is the comments pending approval and the
comment update served with each, together with who may read them. `stateId` names a state:

- The community MUST replace `stateId` whenever a comment enters or leaves the queue, whenever its
  `roles` change, whenever `queries.modQueue.roles` changes, and whenever the key that signs its
  comment updates changes ([BSIP-11](./bsip-11.md#comment-updates-under-delegation)). A reader
  rejects comment updates signed by a key other than the one of the record it holds, so pages built
  under an earlier key are unreadable and a client must be told to ask again.
- The community MUST also replace `stateId` whenever a moderator changes the comment update it
  serves with a queued comment, for example when the author of a queued comment is banned or given
  a flair. The set of comments is then the same and the pages are not, and a client asks again only
  when `stateId` changes.
- The community MUST NOT replace `stateId` because of a change that someone without a role can
  cause in that comment update: the author's `postScore`, `replyScore` and `lastCommentCid`
  ([BSIP-5](./bsip-5.md)), which move with every vote on, and every comment by, that author. A
  `stateId` that moved with them would let anyone test whether an author has a comment in the
  queue, by voting on a public comment of that author and reading the next record. A page
  therefore shows these values as they were when it was built.
- `stateId` MUST be generated at random, with at least 128 bits from a cryptographically secure
  generator. It MUST NOT be derived from the queue's content, from a key, or from a counter.
- `stateId` MUST be present while the queue is empty.
- The `stateId` in an answer is the one of the state the answer describes. The record carries the
  same value once the community has published a record built after that state began. A queue can
  change between the record a client read and the answer it receives, so the two MAY differ.

A client SHOULD remember two values, per community and key: the `stateId` of the last answer it
received, and the record's `queries.modQueue.stateId` at the moment it published the query that
answer belongs to. It SHOULD publish a new query only when the record's `queries.modQueue.stateId`
differs from both. The second value is what stops a client from asking on every refresh while the
record has not caught up with an answer that named a newer state. The one exception is a page of
the last answer that cannot be fetched or decrypted: the client SHOULD then publish a new query
whatever the record shows, and SHOULD limit how often it retries. A
client MUST treat `stateId` as opaque and compare it only for equality.

pkc-js identifies a state by the CIDs of the pending comments, the `author.community` of each
comment's update without `postScore`, `replyScore` and `lastCommentCid`, its `roles`, the roles
allowed to read, and the key that signs comment updates. It generates `stateId` as 16 random bytes in unpadded base64url.

### Encrypted pages

A private moderation queue page is a file whose content is a JSON object:

```jsonc
{ "ciphertext": "<base64>", "iv": "<base64>", "tag": "<base64>", "type": "aes-256-gcm" }
```

with `ciphertext`, `iv`, and `tag` as standard base64 without padding. To produce a page:

1. Build the plaintext page: a moderation queue page as in
   [BSIP-3, Moderation queue](./bsip-3.md#moderation-queue), `{ "comments": [...], "nextCid"?: <cid> }`,
   each entry pairing a comment record with its reduced comment update
   ([BSIP-5](./bsip-5.md#reduced-comment-updates)). `nextCid`, when present, is the CID of the next
   **encrypted** page.
2. Serialize it as JSON and encrypt its UTF-8 bytes with **AES-256-GCM** under the state's key, with
   a random **12-byte IV** from a cryptographically secure generator and no additional authenticated
   data, producing the ciphertext and a 16-byte authentication tag. No padding is added.
3. Store the JSON object above as a file and address it by CID as in
   [BSIP-2, Addressing and fetching](./bsip-2.md#addressing-and-fetching).

The encrypted file, not its plaintext, MUST be at most 1 MiB (1,048,576 bytes), for every page
including those reached through `nextCid`. The growth allowed to later pages in
[BSIP-3, Pages](./bsip-3.md#pages) does not apply. Base64 makes the file about a third larger than
the page it holds; pkc-js puts at most 700 KiB of plaintext in a page.

The key:

- MUST be 32 bytes from a cryptographically secure generator.
- MUST NOT be derived from the community's keys or from any other long-lived secret.
- MUST be replaced when the state changes. A community MUST NOT encrypt the pages of two states under
  one key.
- SHOULD be kept in memory only, and discarded when its state ends.

A client SHOULD keep the key in memory only too. The pages are public objects, so a key written to
storage, a log or a serialized query opens them for whoever reads it.

A community MUST NOT store a moderation queue page in plaintext where others can fetch it while its
queue is private, and MUST NOT include the CID of an encrypted page, or the key, in its record or in
any other public object.

### Reading the queue

Given an answer with `pageCids` and `key`, a client:

1. Fetches the file at `pageCids.pendingApproval` and checks it against its CID
   ([BSIP-16](./bsip-16.md#verifying-what-was-fetched)). It MAY refuse a file over 1 MiB.
2. Parses the envelope, and MUST reject it when `type` is not `aes-256-gcm`.
3. Decrypts with the key and MUST reject the page when the authentication tag does not verify. It
   MUST NOT use any output of a failed decryption.
4. Parses the plaintext as a moderation queue page and verifies its entries as it verifies the
   entries of a public moderation queue page.
5. Follows `nextCid` and repeats, with the same key.

A client MUST perform steps 2 to 4 itself, including when it publishes through a node
([BSIP-17](./bsip-17.md)). It fetches the file through the node by CID, as it would any other
content, and MUST NOT send the key to the node.

If a page cannot be fetched, the queue has probably moved to another state. The client SHOULD publish
a new query and read from its answer.

### Availability

- A community MUST keep the pages of a state retrievable for as long as it hands them out.
- When a state ends, the community SHOULD keep its pages retrievable for a grace period, so that a
  client that was given them can finish reading. pkc-js keeps them for 30 minutes.
- A community MAY build the pages of a state only when the first query for it arrives.

## Rationale

- **Asked for, not published.** The alternative that keeps the pages in the record, encrypted under a
  key that is rotated and handed to each moderator, needs a rotation schedule, key identifiers in the
  record, and clients that store keys. Here a key belongs to one state of the queue and arrives with
  the CID it opens. Nothing is stored on the client, and a removed moderator is locked out at the
  next change of the queue, because `roles` changing ends the state.
- **Pages stay content-addressed files.** A queue can hold hundreds of comments, which does not fit
  in a pubsub message. Delivering only a CID and a key keeps the answer small and lets the pages be
  fetched like any other content, including through a gateway.
- **A symmetric key, not the reader's public key.** Role keys are public by construction. Wrapping
  the pages to them would tie content that stays on the network to keys anyone can collect, and
  would need one copy of the queue per reader. With a random AES-256 key, the pages are safe on their
  own and exist once per state.
- **`stateId` in the record.** Without a public signal, a moderator's client has to publish a query
  per community per refresh to learn that nothing changed. A client that moderates many communities
  would run many exchanges to show an unchanged badge. With `stateId`, it reads the records it already
  fetches and asks only where the value moved.
- **`stateId` is random.** A hash of the queue would let someone whose own comment is pending test a
  guess about what else is queued, the simplest being that theirs is the only one. A random value
  answers nothing but "it changed".
- **`stateId` in the answer too.** The record and the answer are read at different moments. A client
  that remembered only the record's value would ask once more, for nothing, each time the queue
  moved in between: the record then shows the state the client already holds. A client that
  remembered only the answer's value would ask on every refresh until the record caught up. So it
  remembers both, and asks when the record shows neither.
- **A fixed page size.** A client reads a page as an opaque file by CID, and a fetch of arbitrary
  content is capped at 1 MiB. Letting later pages grow, as public pages do, would make them
  unreadable.
- **The client decrypts.** A node that relays the query never sees the key, because the answer is
  encrypted to a key only the client holds. Handing the key to the node to get a readable page back would undo that.
- **No empty `pageCids`.** An empty queue is answered without pages, as a record omits `modQueue`
  while a public queue is empty. Empty objects are also removed from signed records, so the protocol
  has no other place where one is meaningful.

## Backwards Compatibility

- A client that knows only the public queue finds no `modQueue` in the record of a community with a
  private one, and shows an empty queue. Such a client cannot moderate pending comments on that
  community until it implements this BSIP.
- pkc-js makes the queue private by default for communities created with a version that implements
  this BSIP. A community created with an earlier version keeps its public queue, because pkc-js
  writes the visibility `"public"` into its settings when it upgrades. A community operator chooses
  either form.
- A community that moves from a public queue to a private one stops publishing `modQueue`. Pages it
  published before, and that others fetched, cannot be recalled.

## Reference Implementation

pkc-js implements this BSIP. An operator chooses with the node setting `settings.modQueue.visibility`,
`"private"` or `"public"`, and names who may ask with `settings.queries.modQueue.roles`. A client
reads a private queue with `pkc.createCommunityQuery({ signer, query: { name: "modQueue" } })`; the
answer is exposed as `result`, an object with the same interface as a public queue whose `getPage`
decrypts.

An edit of the node settings replaces them as a whole. pkc-js stores the visibility with every edit
and reads settings that leave it out as `"private"`, so a queue becomes public only when an edit
says `"public"`. The one exception is a community created before the setting existed: its stored
settings have no visibility, so on upgrade pkc-js writes `"public"` into them once, and the community
keeps its public queue until its operator chooses otherwise. A community that stops answering
publications altogether cannot answer a query either, so pkc-js refuses a private queue on it: an
edit that turns the challenge exchange off is refused unless the same edit says `"public"`, so
that it never publishes held comments without being told to. A client SHOULD show the operator this
choice as an explicit control.

## Security Considerations

- **What the record reveals.** `stateId` shows that the queue changed between two records. It does
  not show the queue's size, its content, or whether the change was a new pending comment, a
  moderator's decision, or a change of roles. On a quiet community, an author can still correlate a
  change with their own publication.
- **What the network reveals.** Encrypted pages are announced and served like other content. An
  observer who learns a page's CID, for example from provider records or from a peer's requests, sees
  its size, which hints at the queue's length, and how often it is replaced. Padding pages to a fixed
  size would hide the length and is not required.
- **Key delivery.** The key travels in the `CHALLENGEVERIFICATION`, inside `queryResult`. Someone who
  recorded that message, kept the encrypted pages, and later obtains the community's private key or
  breaks the key agreement of [BSIP-4](./bsip-4.md#encryption) can read that state of the queue. The
  pages themselves are not weakened by this: without the key, AES-256-GCM protects them. Because a
  key covers one state, such a break exposes one state per recorded delivery. A moderator's key does
  not open a recorded delivery: the answer is encrypted to a key made for that one query
  ([BSIP-27](./bsip-27.md#the-query-key)).
- **Readers.** Any key allowed to read can copy and republish the queue, and a key whose role is
  removed keeps what it already fetched. The aim is that the queue is not public by default, not that
  it is secret from its moderators.
- **Nodes.** A node that relays the query does not learn the key. It learns that its client asked,
  when, and the CID and size of the pages it fetched for the client. If the client resolves author
  names through the node, the node also learns the names of queued authors who have one.
- **Authorization.** Reading is authorized only through
  [BSIP-8, Role matching](./bsip-8.md#role-matching), against the key that signed the query, when the
  request is validated and again before it is answered. A community SHOULD list in `roles` only roles
  it trusts with everything the queue can contain.
- **Abuse and flooding.** A private queue is filled exactly as a public one, by comments that pass a
  challenge with `pendingApproval`, and a community that caps its queue still drops the oldest entry
  at the cap. Privacy removes an attacker's view of the queue, not their ability to fill it; the
  challenges that admit comments to the queue are what bound that.
- **Resource cost.** Each state costs the community one encryption of the queue and the storage of
  its pages, at most once per change and only when someone asks. Each query costs one challenge
  exchange. Because every reader of a state is given the same pages, the cost does not grow with the
  number of moderators.
- **Integrity.** The authentication tag binds a page to the key, and the key came from the community
  in a signed verification, so a page that decrypts was produced by whoever holds the key. A client
  MUST still verify the entries, since a key holder other than the community could have produced a
  page.

## Copyright

Copyright and related rights waived via [CC0](../LICENSE.md).
