---
bsip:
title: Bitsocial Mini Apps
description: How a client recognizes an interactive post, opens an isolated activity and lets the reader review a suggested reply.
author: Tommaso Casaburi (@tomcasaburi)
discussions-to: https://github.com/bitsocialnet/BSIPs/issues/102
status: Draft
type: Standards Track
category: Application
created: 2026-12-27
requires: 2, 4
---

## Abstract

A Mini App is a small web activity that a reader can open from an ordinary Bitsocial link post.
This proposal defines a link marker, two static files and a short exchange between an isolated
activity and its host client. The activity can suggest text for a reply. The reader decides
whether to take that text into the client's editor. Other clients can open the same website.

## Motivation

A community runs a daily puzzle. Readers on different clients should be able to play the same
round and discuss it under the original post. A conventional embed often requires a custom
integration for each provider. Automatically visiting every link to discover interactive content
also tells external sites who is reading a feed.

An explicit marker lets clients recognize a possible activity locally. A small, public file
format lets an author publish one activity for multiple clients without joining a service,
distributing a client plug-in or obtaining a community's signing key.

## Specification

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT",
"RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as
described in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) and
[RFC 8174](https://www.rfc-editor.org/rfc/rfc8174).

The **host** is the Bitsocial client. The **provider** serves the activity. The **app** is the
document running inside the host. The **source post** is the post the reader opened it from.
Version 1 uses the identifier `bitsocial-miniapp/v1`. Implementing this convention is optional.

### Recognizing a link

An example of the entire value of the [BSIP-2 link](./bsip-2.md#author-set-comment-fields) is
`https://puzzles.example/round/42/#bitsocial-miniapp=v1`.

The host MUST use the verified, signed `link` of the source post. Version 1 applies to top-level
posts only. It MUST NOT infer an app from body text, a gallery, a thumbnail, `linkHtmlTagName`,
an embedded crosspost record, an unsigned extra field or a third-party metadata tag.

For version 1 the link MUST satisfy all of these conditions.

1. Parsing it as an absolute URL without a base under the [URL Standard](https://url.spec.whatwg.org/)
   succeeds. Its serialized form, including the fragment, equals the original string.
2. Its scheme is `https`, its host is a domain name, its port is the default, its username and
   password are empty, and its query is absent. Its path ends in `/`.
3. Its fragment is exactly `bitsocial-miniapp=v1`, compared literally without percent decoding.

Removing the fragment gives the **directory URL**. The provider MUST make that URL usable as
an ordinary website without any host API. The fragment is a request to offer the activity.
It confers no permissions and provides no evidence that the files exist.

For other links, unsupported versions or a disabled feature, apply ordinary link policy. A host
MUST respect the post's moderation, blocking and visibility state before offering a launch.
It MAY decline any provider. A community's existing [publication rules](./bsip-2.md#community-acceptance-of-comments)
still apply, including restrictions on media attachments.

### Offering and loading an app

Before the reader opts in, the host MUST NOT contact the provider on behalf of the reader,
including by prefetching, resolving an app preview, loading a remote thumbnail or creating a
live frame. The host can render the post title and the URL's ASCII hostname locally. It MUST
show the actual destination and explain that opening connects to a third party before the reader
chooses to open the app. A separate action MUST keep the ordinary website accessible wherever
link policy allows it.

After that choice, resolve the two literal filenames below against the directory URL, in order.
The host MUST validate the manifest before requesting the document. Each request is an HTTPS GET
with credentials omitted, no referrer and redirects rejected. A web host MUST use CORS. A
provider SHOULD permit public, credential-free reads with `Access-Control-Allow-Origin: *`.
No account, community, post identifier or tracking parameter may be appended by the host.

| File | HTTP status | Media type | Maximum decoded body |
| --- | --- | --- | --- |
| `bitsocial-miniapp.json` | 200 | `application/json` | 4,096 bytes |
| `app.html` | 200 | `text/html` | 1,048,576 bytes |

Both bodies MUST be valid UTF-8. Compare the media type ignoring case and parameters. Count bytes
after HTTP content decoding and stop reading at the first excess byte. A host MUST bound the time
spent fetching and preparing the app. A failed check, cancellation or timeout ends the attempt.
Never follow a redirect, start a different app or open a browser automatically as recovery.

### Manifest and document

For the example above the first request is for
`https://puzzles.example/round/42/bitsocial-miniapp.json`. Its complete body might be

```json
{
  "version": 1,
  "name": "Daily Puzzle",
  "optional": ["draftReply"]
}
```

The manifest is a JSON object with three required members.

- `version` is the integer 1.
- `name` is a display string of 1 to 64 UTF-8 bytes with no ASCII control characters.
  The host MUST render it as untrusted text, visually separate from the hostname.
- `optional` is an array of at most eight distinct strings. Each matches
  `^[a-z][A-Za-z0-9]{0,31}$`. The only defined value is `draftReply`. The host MUST ignore
  unknown capabilities. The app MUST remain usable with none enabled.

Ignore additional manifest members. They MUST NOT change the entry point, grant authority or
request a different origin. All JSON objects in this specification MUST have unique member names
and all strings MUST consist of Unicode scalar values. String limits count decoded strings
encoded in UTF-8. JSON wire limits count the entire encoded body or message.

The second request is for `https://puzzles.example/round/42/app.html`. The document MUST be
self-contained. It may use inline scripts, inline styles and embedded data images. It MUST work
with no external resources, persistent storage, network API, account or access to the parent
document. A new launch starts a new session. The provider supplies the ordinary website separately.

### Isolation

The host MUST treat every document as untrusted, even on repeat visits. It MUST render the
downloaded bytes in a fresh, opaque-origin sandbox separate from the client. Never insert app
markup into the client document. Keep the provider hostname, close control and all permission
or publishing UI outside the app's drawing area. A reader MUST be able to leave without the
app's cooperation.

On the web the sandbox MUST be at least as restrictive as an iframe with only `allow-scripts`.
Enforce a referrer policy of `no-referrer` and an effective
[Content Security Policy](https://www.w3.org/TR/CSP3/) at least as restrictive as the following
before processing any provider markup.

```text
default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:;
base-uri 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'
```

The host MUST deny device permissions, popups, downloads, forms, top navigation, privileged
bridges, file access and access to client storage. It MUST NOT disclose the parent page URL
as the document base. Native hosts MUST provide equivalent isolation or use the ordinary link.
The host MUST terminate the session on subsequent document navigation. A content policy alone
does not guarantee that the app cannot initiate an external request. See
[Security Considerations](#security-considerations).

### Session messages

Use a fresh [message channel](https://html.spec.whatwg.org/multipage/web-messaging.html#message-channels)
per launch. The web host transfers one port with the initialization message to the new frame's
own window once the initial document loads. The app MUST listen before that load completes and
accept initialization only once, from its parent, with exactly one port. An opaque origin
requires a wildcard target for this transfer. The host MUST target only that window and send
no private data. A native equivalent MUST bind the channel exclusively to that app instance.

Each message is one string containing a JSON object. Its UTF-8 encoding MUST fit in 4,096 bytes.
The following lines show the four permitted shapes. In this example the reader closes the app
without taking its suggestion into the editor.

```jsonl
{"type":"init","protocol":"bitsocial-miniapp/v1","capabilities":["draftReply"]}
{"type":"ready"}
{"type":"draftReply","text":"Solved in 4 moves"}
{"type":"close"}
```

1. **Host to app.** `init` contains the exact protocol identifier above. `capabilities` is
   `["draftReply"]` only if requested in the manifest, supported by the host and permitted for
   this post. Otherwise it is `[]`. It grants permission to suggest text only.
2. **App to host.** All remaining messages travel over the transferred port. The first MUST
   be `ready`. The host keeps the document hidden until then and MUST abandon the session if
   no valid `ready` arrives within ten seconds of sending `init`.
3. **App to host, optional.** After `ready`, one `draftReply` is allowed if enabled. Its `text`
   is a string of 1 to 1,024 UTF-8 bytes. The host MUST display the suggestion as untrusted plain
   text alongside an action to review it in the editor. It MUST NOT open an editor, change
   an existing draft, initiate a challenge or publish solely because a message arrived.
4. **App to host, optional.** After `ready`, `close` ends the session and discards any unaccepted
   suggestion. An app waiting for the user to accept a suggestion MUST stay open.

No other fields, message types, transferred objects or message orders are valid in version 1.
Invalid messages on the active port terminate the session. Ignore app actions on the ambient
window message bus and all messages from closed sessions. The host never sends a posting result.

### Taking a suggestion into the editor

If the reader chooses to review a suggestion, the host MUST first recheck the account, original
target and permission to reply. Invalidate the offer if any changed. The host MUST preserve
existing drafts. If it cannot do so, it MUST decline the handoff. Otherwise it copies the text
into a new editable reply to the source post and ends the app session. The app cannot supply a
destination, author, attachment or publication options.

Show the destination, posting identity or pseudonymity mode, visibility and proposed content in
the client's own UI. A separate, explicit user action is REQUIRED to publish through the ordinary
[BSIP-4 exchange](./bsip-4.md#the-exchange). Cancellation sends nothing. Client limits, content
rules, filtering and community challenges still apply.

On close, cancellation, failure, replacement, account change or loss of access to the source
post, the host MUST invalidate the session, cancel pending loads, close its port, discard
unaccepted text and destroy the sandbox. Late completions MUST have no effect.
An accepted editor draft belongs to the reader and survives sandbox teardown.

### Interoperability examples

Each row varies the example above independently.

| Input or event | Expected behavior |
| --- | --- |
| A valid marked post is scrolled into view | Local offer only. Zero provider requests. |
| Ordinary URL, fragment `bitsocial-miniapp=v2`, or marker only in body text | Ordinary link handling. |
| App disabled or provider blocked | No app launch. Preserve the existing block and visibility policy. |
| Manifest returns a redirect or 4,097 decoded bytes | Stop before requesting `app.html`. |
| Manifest requests only `futureAction` | Initialize with `[]`. The puzzle can still run. |
| A 1,024-byte suggestion with the capability after `ready` | Offer review. No automatic editor or publication. |
| 257 four-byte emoji in `text`, a second suggestion or a suggestion before `ready` | End the session and discard unaccepted text. |
| Reader accepts a suggestion, edits it, then cancels | No publication and no result sent to the app. |
| Old document finishes loading after the reader opens a new post | No effect on the new session. |

## Rationale

An explicit fragment survives in the signed URL while allowing a conventional website at the
same path. Discovery costs no additional feed requests. A plain link can be more useful than an
embed for one-off tools. This convention is for activities users want to discuss in place.

Two fixed filenames avoid an app registry and a second launch destination. The initial limits
favor small activities over connected services. Identity, wallet access, shared state, push
notifications, community installation and in-app purchases would each change the trust model.
This proposal grants none of them. The protocol is independent of any particular SDK.

## Backwards Compatibility

No new publication fields, signature rules, node behavior or community record are required.
Existing clients can follow the link. Sites that already route by fragment should give the
activity a dedicated directory. If a sharing tool removes the fragment, the ordinary page remains.
Other platforms' manifests and tags have no meaning in this convention.

## Security Considerations

- **Trust and abuse.** The signature covers a URL. Its operator can replace either file, change
  owners or serve different content to different readers. Never label an app verified based on
  the post signature or its display name. Hosts should support blocking providers and reporting
  posts. Keep all approval controls recognizable and outside app content. A puzzle score is an
  unverified claim. An app can still display misleading prompts.
- **Privacy.** Loading discloses timing, network address, path and potentially the host origin
  to the provider. A unique path can identify a reader. Omitting credentials does not make
  a request anonymous. Prevent local or privileged network destinations, including in any
  intermediary fetcher. CORS alone does not prevent a request. Decline a launch if the host
  cannot enforce its network policy. Never ask readers to type secrets into the sandbox.
- **Keys and authority.** Opening an app MUST NOT expose a stable user identifier, signing key,
  wallet, account data, logs, challenge permissions or node interface. The channel belongs to
  one untrusted instance. The opaque origin string alone identifies no sender. Losing or
  forwarding a port must never grant the power to publish.
- **Resource cost.** Community nodes store an ordinary link. Hosts bear download, decoding,
  graphics and script costs. A small file can still exhaust memory or monopolize execution.
  Hosts MUST limit concurrent launches and message processing and provide a way to terminate an
  unresponsive instance. Where that is infeasible, retain ordinary links. No background execution
  or automatic retries are required.

## Copyright

Copyright and related rights waived via [CC0](../LICENSE.md).
