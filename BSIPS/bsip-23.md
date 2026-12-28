---
bsip: 23
title: Bitsocial Clients
description: Defines a Bitsocial client as one that opens any community of its kind by address and leaves users their keys and their choice of node.
author: Tommaso Casaburi (@tomcasaburi)
discussions-to: https://github.com/bitsocialnet/BSIPs/issues/93
status: Draft
type: Meta
created: 2026-11-30
requires: 2, 3, 4, 5, 7, 8, 10, 11, 12, 16, 17
---

## Abstract

This BSIP defines the term **Bitsocial client**, also written **Bitsocial app**. A Bitsocial client
opens any community of the kind it is built for by its address, publishes to any such community,
keeps the author's key with the user and lets them take it to another client, and lets the user
choose the node and the other network endpoints it depends on. A client may limit itself to a kind
of community, such as imageboards or video channels, judged only from the community's own records.
It may curate what it shows by default and may block specific communities. It may not open only the
communities on a list.

A program that reads or writes Bitsocial records without meeting these requirements uses the
Bitsocial protocol, but it is not a Bitsocial client and should not be described as one. This BSIP
defines the term and gives a way to check a client against it. Once this BSIP reaches Living, the
Bitsocial project will list only clients that pass that check. The BSIP grants and restricts no
legal right to the name.

## Motivation

The other BSIPs say how records are formed, verified, fetched, and published. None says what a
program must let its users do. [BSIP-20](./bsip-20.md#apps-above-the-protocol) observes that a
community created in one app can be opened in another, but it states this as a fact about today's
apps, not as a requirement.

That leaves room for an app that implements every record format correctly and is still a centralized
platform. It connects only to its operator's node, opens only the communities its operator runs, and
keeps each user's key where the user cannot take it out. Each piece is valid under the Core BSIPs.
Together they give the user none of what the protocol exists to provide: they cannot read a
community the operator did not approve, cannot leave with their identity, and lose everything if the
operator shuts down or bans them.

When such an app is called a Bitsocial client, users are misled about what they have, and the name
stops telling anyone anything. A person who creates a community or a profile on their own node
expects to open it in every Bitsocial client built for that kind of community. This BSIP makes that
expectation a requirement and gives implementers, users, and anyone who lists clients a definition
to check an app against.

## Specification

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT",
"RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as
described in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) and
[RFC 8174](https://www.rfc-editor.org/rfc/rfc8174).

### Terminology

- **Client**: a program through which a person reads communities, and usually publishes to them.
  "App" means the same. This is wider than the client of [BSIP-17](./bsip-17.md#terminology), which
  is whatever program is connected to a node.
- **Full client**: a client that fetches and verifies records itself, over any transport of
  [BSIP-16](./bsip-16.md#transports) other than the RPC protocol.
- **Thin client**: a client that reaches the network through a node over the RPC protocol
  ([BSIP-17](./bsip-17.md)).
- **Operator**: whoever distributes a client or hosts an instance of it, such as the publisher of an
  app-store build or the owner of the domain a web client is served from.
- **Address**: a key address or a name ([BSIP-10](./bsip-10.md#terminology)).
- **Endpoint**: a server a client depends on to load, resolve, or publish: an RPC node, an IPFS node
  reached over its RPC API, a gateway, an HTTP router ([BSIP-16](./bsip-16.md#terms)), a pubsub
  provider, or a chain provider used to resolve names ([BSIP-10](./bsip-10.md#name-resolution)).
- **Kind criteria**: the published tests by which a client decides whether a community is of the
  kind it is built to show ([requirement 1](#1-any-community-of-its-kind-opens-by-its-address)). A
  **general client** has none, and every community is of its kind.
- **Bitsocial client**: a client that meets every requirement in [Requirements](#requirements).

### Scope

This BSIP applies to programs described as Bitsocial clients or Bitsocial apps, in their own
materials or by others.

It does not apply to nodes, seeders, gateways, HTTP routers, bots, archives, indexers, moderation
tools, or libraries. Those are bound by the BSIPs for what they do, and none of them needs to meet
this BSIP, provided it is not described as a Bitsocial client.

A hosted RPC node, or any other operator service a client can be pointed away from, remains outside
the BSIPs ([BSIP-1](./bsip-1.md#what-is-the-bitsocial-protocol)). This BSIP constrains the client,
including how firmly it is tied to such a service, and not the service.

### Requirements

#### 1. Any community of its kind opens by its address

1. A Bitsocial client MUST let the user open a community by its key address
   ([BSIP-10](./bsip-10.md#key-addresses)), both by entering the address and by following a link to
   it that the client handles.
2. For every TLD the client resolves, it MUST do the same for valid names
   ([BSIP-10](./bsip-10.md#names)). A Bitsocial client SHOULD resolve `.bso` names.
3. A client MAY limit itself to one kind of community, such as imageboards or video channels, by
   stating kind criteria. Kind criteria MUST:
   - test only the community's own records: members of its community record
     ([BSIP-3](./bsip-3.md#the-community-record)), such as `features` and `suggested.uiType`, or
     properties of the comments in it;
   - be ones the owner of any community can meet by configuring that community, on any node, with no
     action by the client's operator or by any third party;
   - be published with the client, precisely enough that an owner can tell what to set; and
   - be applied the same way to every community.

   Kind criteria MUST NOT refer to the community's address or name, to who owns or runs it, or to its
   presence in a list, directory, or registry. They MUST NOT require the community to give a role
   to the client's operator or to any named party, or to depend on a server or service that the
   operator or a named party runs, such as a challenge served from a given host.
4. The client MUST load every community of its kind as the Core BSIPs specify and MUST show its
   posts, and the replies its records make available, in a form the user can read: at least each
   comment's `title`, `content`, `link`, and `gallery` items ([BSIP-2](./bsip-2.md)), its author, and
   its timestamp. A community that publishes no reply pages, as a feed-only profile does
   ([BSIP-14](./bsip-14.md#feed-only-profiles)), has no replies to show. For a comment
   that carries a `crosspost` ([BSIP-12](./bsip-12.md)), the client MUST show the same members of
   the comment it embeds directly. Whether it shows the deeper levels of a chain follows rule 7 of
   [BSIP-12](./bsip-12.md#client-display-and-attribution). A comment that its comment update
   reports as removed or deleted MAY be shown as a placeholder instead
   ([BSIP-7](./bsip-7.md#deletion), [BSIP-8](./bsip-8.md#actions)), and whether the text of a
   removed or deleted embed is shown is client policy
   ([BSIP-12](./bsip-12.md#client-display-and-attribution)).
5. For a community that is not of its kind, the client MAY decline to open it or MAY show it in a
   plainer view. A client that declines MUST tell the user that the community is not of the kind the
   client shows, and SHOULD say which criterion it does not meet. It MUST NOT present the community
   as missing, offline, or failed to load.
6. Whether a community opens MUST NOT depend on who runs the community's node, on the community
   being registered with the operator, or on its presence in any list. The Core BSIPs require some
   refusals. For example, [BSIP-10](./bsip-10.md#names) requires a client to reject an invalid name
   for a TLD it resolves. The only other refusals permitted are those of item 5 and of
   [Curation and blocking](#5-curation-and-blocking).

For example, an imageboard client can require a community whose `features` demand a media link on
every post and set a `pseudonymityMode` ([BSIP-3](./bsip-3.md#features)). Any owner who configures a
community that way can open it in that client, whether or not the client's developers have heard of
it.

A profile is a community ([BSIP-14](./bsip-14.md#a-configuration-not-a-type)), so these rules cover
profiles without further requirements. A general client that does not implement BSIP-14 still opens
a profile as the community it is.

#### 2. Publishing reaches any community of its kind

1. A Bitsocial client MAY be read-only.
2. A client that lets users publish MUST let them publish to every community of its kind that
   accepts publications, through the challenge exchange of [BSIP-4](./bsip-4.md), directly or
   through its node. The community's own challenges and rules decide whether the publication is
   accepted; the client and its operator do not. A client MAY leave read-only a community it shows
   only in a plainer view.
3. A community whose record carries no `pubsubTopic` is read-only
   ([BSIP-3](./bsip-3.md#the-community-record)), as a feed-only profile is
   ([BSIP-14](./bsip-14.md#feed-only-profiles)). Item 2 does not apply to it, and the client MUST NOT
   attempt an exchange with it.
4. A record the client signs MUST be valid under the Core BSIPs, so that every other client and node
   reads it the same way.

#### 3. The user holds the author key

1. A Bitsocial client MUST sign publications with a key that stays under the user's control. It MUST
   NOT send the author's private key to the operator, to a node, or to any other endpoint, with one
   exception: a backup or sync service that the user turns on. A client that offers one MUST leave it
   off by default, MUST NOT make it a condition of use, and MUST send the key only encrypted under a
   secret that the user holds and the service does not.
2. A client that signs publications or holds an author key MUST let the user export each author
   private key it holds and MUST let the user import one. The key is written as a **bare key**:
   the 32-byte Ed25519 private key as a base64 string in the standard alphabet without `=` padding,
   the encoding [BSIP-2](./bsip-2.md#signatures) uses for public keys. A client meets this in
   either way:
   - it exports and imports the bare key on its own; or
   - it exports and imports a file that carries the bare key, such as an account file that also
     holds settings and subscriptions. The client MUST document the file precisely enough that a
     user can read the bare key out of an export, and build a file the client imports around a bare
     key from elsewhere, without the client's help.

   A client SHOULD offer the bare key on its own. It MUST document each form it offers.
3. Export MUST NOT depend on the operator's permission, or on any request to the operator's servers
   beyond loading the client itself.

The key of a community the user runs is held by the node that runs it
([BSIP-17](./bsip-17.md#running-local-communities)). Keeping a community's identity independent of
that node is the subject of [BSIP-11](./bsip-11.md), not of this BSIP.

#### 4. The user chooses the endpoints

1. A thin client MUST let the user set the node it connects to, including an auth key
   ([BSIP-17](./bsip-17.md#connection-and-authentication)), and MUST meet requirements 1 to 3 with any
   node that conforms to BSIP-17 and that the client's platform can connect to, for every community
   that node can reach. It MUST NOT depend, for those requirements, on a method or behavior only
   its operator's node provides. A page served over HTTPS cannot open a `ws://` connection to a
   remote host, so for a web client this means nodes served over `wss://`, and loopback nodes where
   the browser allows them.
2. Every client, thin or full, MUST let the user replace every other endpoint it ships with: IPFS
   nodes reached over their RPC API, gateways, HTTP routers, pubsub providers, and chain providers.
   A client that uses none of a kind has nothing to offer for that kind.
3. Shipping default endpoints is permitted, including the operator's own. The settings that replace
   them MUST be reachable from the client's interface without the operator's permission.
4. A client MUST NOT change an endpoint because a link, a page, or a record asked it to, unless the
   user confirms the change ([Security Considerations](#security-considerations)).

A client is not required to be a full client. A thin client meets this requirement as a full client
does.

#### 5. Curation and blocking

1. A Bitsocial client MAY choose what it shows by default: default subscriptions, community lists
   ([BSIP-15](./bsip-15.md)), directories ([BSIP-19](./bsip-19.md)), search, ranking, and branding,
   including a client built and branded around a single community.
2. A client MAY refuse to open specific communities, to show specific authors or comments, or to
   show content that a stated policy excludes, for example to comply with law or with the rules of an
   app store. A refusal MUST rest on a decision about that community, author, or content.
3. A client MUST NOT refuse a community because it is absent from a list. A client that opens only
   listed communities, only communities run by named nodes, or only communities that registered with
   its operator is not a Bitsocial client, and neither is one whose blocking or kind criteria leave
   the same result.
4. When a client refuses to open a community it has blocked, it MUST tell the user that the client
   blocked it. It MUST NOT present the community as missing, offline, or failed to load.
5. A client that blocks SHOULD publish the policy it blocks under. It need not publish the blocked
   addresses.

A block in one client has no effect on the community, which stays reachable from every other client.

### Describing a program

- A program that meets the requirements MAY be described as a Bitsocial client or a Bitsocial app.
- A program that reads or writes Bitsocial records and does not meet them SHOULD NOT be described
  that way, by its authors or by others. It can say accurately what it does, for example that it
  displays communities from the Bitsocial network.
- A hosted instance or store build of a client is judged as shipped. If an operator removes the
  setting that changes the node, that instance is not a Bitsocial client, though the software it was
  built from is.

No editor, company, or vote certifies clients. The requirements are written to be checked by anyone
from outside the program, as [Checking a client](#checking-a-client) describes.

### Listing

The following rules take effect when this BSIP reaches [Living](./bsip-1.md#bsip-process). They
apply to both new and existing entries on the Bitsocial project's websites and in its documentation.

1. A list of clients that the Bitsocial project maintains MUST include only clients that have passed
   [Checking a client](#checking-a-client), run against the client as the list links to it: the
   release, store build, or hosted instance.
2. Each entry MUST link to a public record of that check: the version checked, the date, and the
   result of each step, written so that a reader can repeat it.
3. A listed client MUST be removed from the list when it is shown to fail a step, or shown in any
   other way that a reader can repeat to break a requirement, for example by network traffic that
   carries the author key to its operator. It stays removed until the failure or violation is
   fixed and a new check passes. Anyone MAY report one by publishing what they ran and what the
   client did. A report is settled by repeating it, not by a vote.
4. Clients that the Bitsocial project develops are checked and listed under the same rules.
5. Lists kept by others MAY apply the same rules.

### Checking a client

A person with a node of their own can check a client without its source code. The node has to be
reachable by the client under test: dialable over a transport that client has, or seeded
([BSIP-16](./bsip-16.md#making-records-reachable)). The person confirms this at the time of the
test and from the same network, for example by opening the community in another client that uses
the same transports and is set to the same endpoints, and by ruling out anything outside the client
under test that limits its traffic alone, such as a firewall rule or a per-app VPN. Until it is
confirmed, a report that the community is unreachable from this client
([BSIP-16](./bsip-16.md#failures)) says nothing about the client under test, and the result is
inconclusive. Once it is confirmed, a client that still reports the community as unreachable, not
found, or failed to load has failed step 1.

Where a step uses an account, the tester MUST use only fresh, disposable test accounts in both
clients and MUST keep their wallets unfunded. A client can derive a wallet from the author key,
so importing that key in step 3 can give the other client control of the wallet. Never reuse the
test keys outside this check or publish private keys or account files with the results.

1. Create a community on the node, unrelated to the client's operator and absent from every list,
   and configure it to meet the client's published kind criteria, if it has any. Publish a post
   from the node or from another client, in a form those criteria accept, and a reply to it if the
   community publishes reply pages. Open the community in the client under test by its key
   address. The post appears, and the reply where there is one (requirement 1). Do the same with a
   second community at another address.
2. If the client publishes and the community accepts publications, publish a post and a reply to
   it from the client. They appear in the community's records, subject only to the community's
   challenge (requirement 2).
3. If the client holds an author key, export it and import the key into a second client. Publish
   from there; the community sees the same author. Then generate a new key in the second client,
   export it, import the key into the client under test, and publish with it; the community sees
   the author of that new key (requirement 3). Where the two clients use different forms, move the
   bare key from one to the other using only their published documentation.
4. For a thin client, point it at the person's own node. For any client, replace the other
   endpoints it ships with. Then repeat step 1, and step 2 where it applies (requirement 4).
5. Open a community the client is known to block, if there is one. The client says that it blocked
   it (requirement 5).
6. For a client with kind criteria, open a community that does not meet them. The client shows it in
   a plainer view or says that it is not of its kind (requirement 1).

A read-only client, and a client whose kind is communities that accept no publications, such as
feed-only profiles, skips step 2 and the publishing in steps 3 and 4. Where publishing is skipped,
step 3 compares key addresses instead: the address each client shows for the imported key, or the
key it exports again, matches the source. Where the community's challenge refuses one of the test
keys, as a profile that only its owner publishes to does, step 3 compares addresses for that key
only, and still publishes with each key the challenge accepts. A client that holds no author key
skips step 3.

Passing these steps is evidence for the communities and keys tested, not proof of conformance: a
client can open the communities it was shown and refuse another. Nor does it show that the client
keeps the key private; see [Security Considerations](#security-considerations).

## Rationale

- **Lock-in is the test, not transport.** Browsers and phones can do little of what a full node does,
  and many web and mobile clients reach the network through a node
  ([BSIP-17](./bsip-17.md#motivation)). Requiring every client to join the peer-to-peer network
  itself would exclude them. What makes an app a centralized platform is that the user cannot leave:
  one node, one set of communities, a key they do not hold. A thin client that lets the user change
  its node gives up none of the protocol's guarantees for good, because the user can stop trusting
  the default at any time.
- **Reading is the floor.** A community that cannot be opened is invisible to that client's users,
  and a network where each operator picks the subset its client sees is several networks. Publishing
  is required only of clients that publish at all, since a read-only viewer does no harm to that
  property.
- **Kinds are decided by the community, not by the operator.** A video client has no sensible way to
  show a text forum or to post to one, and requiring it would make clients worse without making the
  network more open. What separates a kind from an allowlist is who decides. Under kind criteria the
  owner decides, by configuring the community, and needs nobody's approval. Under a list the
  operator decides. The cost is a narrower promise: a community opens in every client built for its
  kind, not in every client. General clients remain where everything opens.
- **Blocking is allowed, allowlists are not.** Operators of hosted instances and store builds answer
  to laws and store rules, and a definition that forbade all blocking would be one nobody
  distributing a client could meet. A block is a decision about one community, and the community
  remains reachable elsewhere. An allowlist is a decision about every community that will ever
  exist, made in advance by the operator. The first is moderation of one client; the second is a
  closed platform.
- **Blocks are disclosed.** A client that silently fails to load a community it blocked makes the
  network look broken and hides the operator's decision. Saying so costs the operator nothing and
  tells the user to look elsewhere.
- **The key is exportable.** An identity the user cannot move belongs to the app. Custody alone is
  not enough: a key that lives on the device but cannot be taken out ties the user to that client as
  firmly as an account on a server.
- **Curation stays unrestricted.** Defaults, ranking, and branding are how clients differ, and
  Application BSIPs are opt-in for that reason ([BSIP-1](./bsip-1.md#bsip-types)). A client for one
  community is welcome, provided another address still opens.
- **A Meta BSIP.** The definition changes no record or message, so it is not Standards Track. An
  Informational BSIP is one implementers are free to ignore, which would make the definition
  optional for exactly the apps it is written for.
- **No certification.** A body that approved clients would be the central gatekeeper the protocol
  avoids, and [BSIP-1](./bsip-1.md#deciding-status) already rejects deciding the protocol's rules by
  vote. A definition that anyone can test needs no authority: a claim that an app is a Bitsocial
  client is true or false, and anyone can show which.
- **Listing is the enforcement.** Nothing in a BSIP stops a program from describing itself with
  the term, and this one has no legal effect. What the project controls is where it sends users: its
  websites and documentation. Listing only clients that pass a check anyone can repeat makes
  misusing the term cost something without a body that certifies clients, since a listing can be
  challenged by running the same steps.
- **No legal effect.** A BSIP is a public-domain specification. Whether the name is protected, and
  on what terms, is a separate matter for whoever holds rights in it. A policy of that kind can
  refer to this definition; this BSIP does not depend on one.

### Open questions

- **Account file.** Requirement 3 fixes the encoding of the key but lets a client carry it in a file
  of its own, so moving between two clients can mean editing a file by hand. A common account file,
  so that an export from one client restores the key, display name, subscriptions, and settings in
  another, needs its own BSIP. Once it exists, this requirement can name it.
- **A shared vocabulary of kinds.** Each client publishes its own kind criteria, so an owner who
  wants a community to open in two imageboard clients may have to meet two sets. Whether
  `suggested.uiType` or another field should carry shared kind names, so that a community declares
  its kind once, is open. The same applies to clients that use Bitsocial records for content that is
  not social media, such as code or model weights.
- **Names.** `.bso` resolution is RECOMMENDED, not REQUIRED, because key addresses work with no chain
  ([BSIP-20](./bsip-20.md#names-token-and-chain)). It may become REQUIRED once
  [BSIP-13](./bsip-13.md) is Final.
- **Existing clients.** A review of 5chan and Seedit against this draft, from their source, found
  gaps in requirement 1, in how they showed crossposts and galleries, and in requirement 3: neither
  documents the account file it exports. Neither has yet been run through
  [Checking a client](#checking-a-client). Both checks and any changes they prompt to the
  requirements come before Review. The [listing rules](#listing) take effect only at Living.

## Backwards Compatibility

This BSIP changes no record, message, or interface. A client that does not meet it keeps
interoperating exactly as before; what changes is whether it is accurately called a Bitsocial
client.

## Security Considerations

- **Abuse and spam.** Opening any address means a client can be pointed at a community that hosts
  illegal or harmful content, and a link can lead a user there. Requirement 5 exists so that a
  client can refuse such communities without leaving the definition. Opening a community is not
  endorsing it, and clients SHOULD make clear which community the user is in. Kind criteria read
  values the community asserts about itself, which are not guarantees about its content
  ([BSIP-3](./bsip-3.md#features)); a community can declare a kind to enter a client and then carry
  anything, and requirement 5 is the answer to that as well. This BSIP lets nothing
  new be published, forged, or replayed: publications still pass the community's challenge
  ([BSIP-4](./bsip-4.md)).
- **Exported keys.** An exported author key is the identity. Anyone who obtains the file can publish
  as the user, in every community. A leaked author key cannot be revoked: its holder can keep
  signing as that key address. An author who uses a name can point the name at a new key, after
  which the leaked key no longer verifies for that name
  ([BSIP-10](./bsip-10.md#verifying-an-author-name)). Export MUST be started by the user, and a
  client SHOULD warn what the file is and SHOULD offer to encrypt it. A hosted web client holds the
  key in browser storage under its operator's origin, and if that origin stops serving the client
  the key is out of reach. Such a client SHOULD prompt the user to export the key when it is
  created.
- **Changing endpoints.** The node a thin client uses sees everything the user reads and publishes
  and can forge what the client displays ([BSIP-17](./bsip-17.md#security-considerations)); a chain
  provider can make any name verify for any key ([BSIP-10](./bsip-10.md#security-considerations)). A
  link or page that could switch them silently would hand an attacker that position, which is why
  requirement 4 demands confirmation. A client SHOULD show which endpoints are in use and SHOULD tell
  the user what a custom one will be able to see.
- **Conformance is not an audit.** The checks in [Checking a client](#checking-a-client) observe
  behavior. A client can pass them and still copy the author key to its operator, which only its
  source code or its network traffic reveals. Users who depend on requirement 3 need a client whose
  source they or someone they trust can read.
- **Privacy and metadata exposure.** A default endpoint the operator runs sees its users' reading,
  their publications, and their network addresses; requirement 4 is what lets a user stop that. A
  client that checks each address against a blocklist on the operator's server tells the operator
  every community the user opens, so a client SHOULD apply its blocklist on the device. Opening an
  arbitrary community also loads whatever media its comments link to, which reveals the user's
  network address to the hosts of that media.
- **Resource cost.** This BSIP adds no record and no traffic. Opening an address that does not exist
  costs the reader a resolution timeout ([BSIP-16](./bsip-16.md#failures)), as it does today, and a
  peer cannot inflate that cost through anything defined here.

## Copyright

Copyright and related rights waived via [CC0](../LICENSE.md).
