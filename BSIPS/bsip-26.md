---
bsip: 26
title: Non-Custodial Email Accounts
description: An email and password login that restores an author key in any app using the same account service, which stores the key but cannot read it.
author: Tommaso Casaburi (@tomcasaburi)
discussions-to: https://github.com/bitsocialnet/BSIPs/issues/95
status: Draft
type: Standards Track
category: Application
created: 2026-12-10
requires: 2, 10, 11, 14, 17
---

## Abstract

This BSIP specifies a non-custodial **account**: an email address and a password that a user logs
in with at an **account service**, from any app that implements this BSIP and reaches that service.
The account holds one Ed25519 key, the **account key**: the author key that signs the user's
publications ([BSIP-2](./bsip-2.md#signatures)) and anchors their profile ([BSIP-14](./bsip-14.md)). The app derives two values from the password on
the device: an **auth secret**, which the service checks at login, and a **wrapping key**, which
encrypts the account key before the service keeps a copy. The service never receives the password,
the wrapping key, or the account key in plaintext, so it cannot read the key and cannot reset the
password. Recovery is a backup of the key that the user keeps.

This BSIP fixes the derivation (Argon2id, HKDF-SHA256, AES-256-GCM) and its parameters, the
encrypted key format, the HTTP API an account service exposes, how an app finds a service, and how a
service, or a node of the user's own, hosts the account's profile and communities without holding
any of their keys. Every app that implements it also works without an account, with an imported key
and the user's own node.

## Motivation

Users expect to sign in with an email and a password, and to find the same identity on every
device and in every app. A Bitsocial identity is a private key, which leaves an app two poor options
without a shared account: keep the key only on the device, where it is lost with the device and most
users never learn it exists, or keep it on a server, which makes the server the owner of every
identity on it.

Apps built around a user profile want the same login: Seedit, Bitsocial Forum, and a
general-purpose Bitsocial app. Apps where users post anonymously, such as 5chan, have no accounts and
do not need this BSIP. If each profile-based app defines its own scheme, the same email and password give a different key in each app, or one app
cannot open the key another app stored. A different salt, info string, or encoding is enough to lock
a user out, so the scheme has to be specified byte for byte. Hosting providers want to offer the
login as well, and without a shared API an app works only with the providers whose API it copied.

[BSIP-1](./bsip-1.md#what-is-the-bitsocial-protocol) puts swappable operator products out of scope.
This BSIP does not describe any operator's service. It specifies what an app and an account service
must share for the service to be swappable, as [BSIP-17](./bsip-17.md) does for nodes.

## Specification

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT",
"RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as
described in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) and
[RFC 8174](https://www.rfc-editor.org/rfc/rfc8174).

### Terminology

- **Account key**: an Ed25519 keypair. Its private key is the 32-byte Ed25519 seed. Its public key
  is the `signature.publicKey` of the user's publications ([BSIP-2](./bsip-2.md#signatures)).
- **Account address**: the key address of the account key ([BSIP-10](./bsip-10.md#key-addresses)).
- **Account service**, or **service**: an HTTPS server that implements the
  [HTTP API](#http-api) of this BSIP.
- **Account**: an entry at one service that binds one normalized email address to one account key.
- **App**: a client that implements this BSIP.
- **Master key**, **auth secret**, **wrapping key**: the values the app derives from the email and
  password ([Derivation](#derivation)).
- **Encrypted account key**: the account key encrypted with the wrapping key
  ([Encrypted account key](#encrypted-account-key)).
- **Key proof**: a signature by the account key over a challenge the service issued
  ([Key proofs](#key-proofs)).
- **Token**: a bearer credential the service issues at login ([Tokens](#tokens)).
- **Bare key**: the account private key as a base64 string in the standard alphabet without `=`
  padding (43 characters), the encoding [BSIP-2](./bsip-2.md#signatures) uses for public keys.

### What an account is

An account binds an email and a password, at one service, to one account key.

1. A service MUST hold at most one account per normalized email
   ([Derivation](#derivation)) and at most one account per account key.
2. A key MAY have accounts at several services. They are independent: each has its own email and
   password, and logging in at one says nothing about the others.
3. While the user is logged in to an account, the app signs the user's publications with the account
   key. The user's author identity is the account address in every app.
4. The user's profile is the author community at the account address ([BSIP-14](./bsip-14.md)). An
   app logged in to the account therefore finds the profile from the key alone, without asking the
   service.
5. The account holds the key and nothing else. Display name, subscriptions, settings, and the keys of
   communities the user created are not part of it. What others see about the user, such as a
   display name, is published in the profile.

This BSIP gives the login no name. An account exists only at the service where it was created
([Finding a service](#finding-a-service)), so a name that several apps share for the login is
accurate only when those apps ship the same default service.

### Non-custodial requirements

An app:

1. MUST derive the auth secret and the wrapping key on the device, as [Derivation](#derivation)
   specifies.
2. MUST NOT send the password, the master key, the wrapping key, or the account private key to the
   service or to any other party. Only the email, the auth secret, the encrypted account key, and key
   proofs leave the device.
3. MUST encrypt the same key it proves, in `signup` and in `credentials`.
4. MUST NOT accept a password shorter than 8 Unicode code points, and SHOULD refuse common
   passwords. The service never sees the password, so only the app can check it.
5. MUST tell the user, before creating an account, that the service cannot recover a forgotten
   password, and MUST offer the key backup ([Key backup and recovery](#key-backup-and-recovery)).

A service:

1. MUST NOT define any request, in this API or in a feature it attaches to the account, that carries
   the password or the account private key.
2. MUST store the auth secret only as a one-way hash of it, never in a form from which the auth
   secret can be recovered.
3. MUST store the encrypted account key as received and return it unchanged at login.
4. MUST NOT replace an account's auth secret or encrypted account key except through a
   `credentials` request carrying a key proof by the account key. A service therefore offers no
   password reset by email, by support request, or by any other means that does not involve the
   account key. It MAY disable or delete an account.
5. MUST NOT make a feature it attaches to the account conditional on holding the account key or any
   other key of the user ([Hosting](#hosting)).

### Derivation

The app derives the auth secret and the wrapping key from the email and the password as follows.

1. **Normalize the email.** Apply, in order:
   1. Unicode Normalization Form C (NFC).
   2. Remove the leading and trailing code points that ECMAScript's `String.prototype.trim` removes,
      and no others: U+0009 to U+000D, U+0020, U+00A0, U+1680, U+2000 to U+200A, U+2028, U+2029,
      U+202F, U+205F, U+3000, and U+FEFF. U+0085 has the Unicode `White_Space` property but is not in
      this set, so it stays and the email then fails the check below.
   3. Lowercase with the Unicode default case conversion, full mappings, independent of locale, as
      ECMAScript's `String.prototype.toLowerCase` does.
   4. NFC again, because lowercasing can leave a string that is not in NFC: `T` followed by U+0308
      lowercases to `t` followed by U+0308, whose NFC form is U+1E97.

   An email is in normalized form when these steps leave it unchanged.

   The steps use the data of Unicode 16.0. Later Unicode versions assign new code points and give
   some of them case mappings, so the same input could otherwise give different salts on different
   runtimes. An email, as typed and after the steps, MUST therefore contain only code points
   assigned in Unicode 16.0 (General_Category other than `Cn`); an app or service MUST reject any
   other as invalid, and one whose Unicode data is older MUST also reject the code points its own
   data leaves unassigned. For the code points assigned in 16.0, later versions keep NFC unchanged.
   [`assets/bsip-26/unicode-16.0-assigned.json`](../assets/bsip-26/unicode-16.0-assigned.json) lists
   the assigned ranges for runtimes that cannot ask for a Unicode version.

   The result is the **normalized email**. It MUST be at most 254 UTF-8 bytes, MUST contain no
   code point that has the Unicode `White_Space` property, is a control character (General_Category
   `Cc`), or is U+FEFF, and MUST contain `@` with at least one code point before its
   last `@` and one after it. Apps and services MAY apply stricter syntax checks.
2. **Encode the password** as the UTF-8 bytes of its NFC form. The password is not trimmed or
   case-folded. NFC also uses the data of Unicode 16.0: the app MUST reject a password that contains
   a code point not assigned in Unicode 16.0, or one its own Unicode data leaves unassigned, because
   runtimes with different data would order or compose such code points differently.
3. **Build the salt**: the UTF-8 bytes of `bitsocial-account-v1:` followed by the normalized email.
4. **Derive the master key** with Argon2id ([RFC 9106](https://www.rfc-editor.org/rfc/rfc9106),
   version `0x13`) over the password bytes and the salt, with no secret value and no associated
   data, and these parameters:

   | Parameter | Value |
   | --- | --- |
   | memory size `m` | 65536 KiB (64 MiB) |
   | passes `t` | 3 |
   | parallelism `p` | 4 |
   | tag length `T` | 32 bytes |

5. **Expand** the master key with HKDF-SHA256 ([RFC 5869](https://www.rfc-editor.org/rfc/rfc5869)),
   with a salt of 32 zero bytes and an output length of 32 bytes:
   - the **auth secret**, with info `bitsocial-account-v1:auth`;
   - the **wrapping key**, an AES-256-GCM key, with info `bitsocial-account-v1:key-wrap`.

   The info strings are UTF-8 bytes. The auth secret is sent as base64url without `=` padding
   (43 characters).

The parameters are fixed. An app MUST use exactly these values to create, log in to, and change
an account, and there is no request in which a service chooses them. A later scheme with other
parameters uses strings other than `bitsocial-account-v1` and a different `v` in the encrypted
account key, and is specified with how an app tells which scheme an account uses.

### Encrypted account key

The encrypted account key is a JSON object with exactly these members:

```json
{
  "v": 1,
  "iv": "AAECAwQFBgcICQoL",
  "ciphertext": "0T4u3aMB_T3dhnIOMmFVW606VC1WntIgpY5aQYA0BEZK0-tu1WjFEORdSO_QGmKJ"
}
```

- `v`: the number `1`, the scheme of this BSIP.
- `iv`: 12 bytes, base64url without padding (16 characters). The app MUST generate a fresh random
  `iv` every time it encrypts the key.
- `ciphertext`: the AES-256-GCM encryption of the 32-byte account private key under the wrapping
  key, with `iv` as the nonce and empty additional data, followed by the 16-byte tag: 48 bytes,
  base64url without padding (64 characters).

A service MUST reject, with `invalid_request`, an encrypted account key that has other members,
another `v`, or values that do not decode to these lengths. It cannot check the ciphertext. An app
that logged in but cannot decrypt the key, or whose decrypted key is not 32 bytes, MUST report an
error and MUST NOT treat the account as new or generate a key for it.

### Key proofs

A request that only the holder of the account key may make carries a key proof. The app first asks
the service for a challenge ([`challenge`](#challenge)), then signs this message with the account key
using Ed25519, over its UTF-8 bytes:

```text
bitsocial-account-v1
action: <action>
service: <service>
challenge: <challenge>
```

The lines are joined by a single line feed (U+000A), with no trailing line feed.

- `action` is the name of the endpoint the proof is for: `signup`, `credentials`, or `delete`.
- `service` is the service's `api` URL, character for character as the discovery document gives it
  ([Finding a service](#finding-a-service)), for example
  `https://accounts.example/bitsocial-account/v1`. Two services on one host have different `api`
  URLs, so a proof for one does not verify at the other.
- `challenge` is the challenge exactly as the service issued it.

The proof is sent as:

```json
{
  "publicKey": "iojj3XQJ8ZX9UtstPLpdcspnCb8dlBIb83SIAbQPb1w",
  "challenge": "test-challenge-ascii",
  "signature": "HrkvFFqGmCLn8/Z/MlLeiI5Z6aFOtLvow+oVQk/1Z5E+eR+WOZA6FAaFv3sYEQt/M06j3yJNfRS/xqtuGaSyBA"
}
```

`publicKey` (32 bytes) and `signature` (64 bytes) are base64 in the standard alphabet without `=`
padding, as in [BSIP-2](./bsip-2.md#signatures). This example signs `action: signup` with `service:
https://accounts.example/bitsocial-account/v1`.

A service MUST accept a key proof only if the challenge is one it issued, has not expired, and has
not been presented before, and if the signature verifies over the message built with its own `api`
URL and the action of the endpoint that received it. A challenge is spent by the first request that
presents it, whatever the outcome, and the service MUST spend it atomically so that two concurrent
requests cannot both use it.

### Finding a service

A service is named by a host name, for example `accounts.example`. The app fetches
`https://<host>/.well-known/bitsocial-account`, which returns a JSON object:

```json
{
  "v": 1,
  "api": "https://accounts.example/bitsocial-account/v1",
  "node": "wss://node.accounts.example",
  "antispam": { "type": "turnstile", "sitekey": "<site key>" }
}
```

- `v` (REQUIRED): the number `1`.
- `api` (REQUIRED): an `https:` URL with no query or fragment that does not end with `/`. Each
  endpoint is at `api` followed by `/` and the endpoint's name. The URL, as written here, is the
  `service` of every key proof.
- `node` (OPTIONAL): a `wss:` URL with no path, query, or fragment, of a [BSIP-17](./bsip-17.md) node
  that accepts the account's token as its auth key ([Hosting](#hosting)).
- `antispam` (OPTIONAL): what the service requires at sign-up ([`signup`](#signup)).

Apps MUST ignore members they do not know.

**Default and choice.** An app MAY ship a default service and use it without asking. It MUST let the
user set another service by its host name, and SHOULD offer that outside the main sign-in form, for
example in advanced settings. Users sign in with an email and a password; the service is a setting.

- The app MUST record, with each account the user logs in to, the service it belongs to, and MUST
  send that account's requests only there. Changing the app's default service does not move
  existing accounts.
- An app MUST NOT change the service because a link, a page, or a record asked it to, unless the
  user confirms the change.
- When the user has set a service other than the app's default, the app MUST show that service's
  host name where the user signs in, so that the user knows where the account is.
- An account exists only at the service where it was created. A user logs in from another app with
  the same email and password only when that app reaches the same service. Apps that want their
  users to share accounts therefore use the same default service ([Open questions](#open-questions)).

### HTTP API

Every request is a `POST` to `api` followed by `/` and the endpoint's name, over HTTPS, with a
UTF-8 JSON body and `content-type: application/json`, except `logout`, which has no body. Every
response body is a JSON object.

- The API uses no cookies. A request that needs a token sends it as
  `authorization: Bearer <token>`.
- A service SHOULD allow cross-origin requests from any origin, by answering CORS preflight requests
  and sending `access-control-allow-origin: *`, so that web apps on any origin can use it.
- A request that fails gets a non-2xx status and the body `{ "error": "<code>", "message": "<text>" }`.
  `message` is for developers. Apps decide what to show from `error` and SHOULD NOT show `message`
  to users as it is.
- A service MUST ignore request members it does not know; an app MUST ignore response members it
  does not know.
- A service SHOULD rate-limit `challenge`, `signup`, `verify`, and `login` by client address, and
  `verify` and `login` also by email, answering `429` with `rate_limited` and MAY send `retry-after`.

| Endpoint | Authorized by | Request | Success |
| --- | --- | --- | --- |
| `challenge` | nothing | `{}` | `200 { challenge, expiresAt }` |
| `signup` | key proof | `{ email, authSecret, encryptedKey, keyProof, antispam?, label? }` | `200 { token }` or `202 { verification }` |
| `verify` | auth secret and emailed code | `{ email, authSecret, code, label? }` | `200 { token }` |
| `login` | auth secret | `{ email, authSecret, label? }` | `200 { token, encryptedKey }` |
| `logout` | token | none | `200 {}` |
| `credentials` | key proof | `{ email, authSecret, encryptedKey, keyProof }` | `200 { token }` or `202 { verification }` |
| `delete` | key proof | `{ keyProof }` | `200 {}` |

In every request, `email` is a normalized email, and the service MUST reject one that is not already
in normalized form, with `invalid_email`, rather than normalize it, because the app derived its
secrets from the form it sent. `authSecret` is 32 bytes in base64url without padding. `label`, when
present, is 1 to 60 code points naming the app, which the service MAY show the user in a list of
logged-in devices.

#### `challenge`

Returns `{ "challenge": "<string>", "expiresAt": <Unix time in milliseconds> }`. The challenge is 1 to
512 bytes, each in the range 0x21 to 0x7E. A service SHOULD expire challenges 5 minutes after
issuing them.

#### `signup`

Creates an account for the email, bound to the key that signed `keyProof` (action `signup`).

- `encryptedKey` is the account key encrypted as specified above, and `authSecret` is derived from
  the email and the user's password.
- If the discovery document has `antispam`, the request MUST carry `antispam`:
  `{ "type": "<type>", "token": "<string>" }`. The only type this BSIP defines is `turnstile`, for
  which the app obtains `token` from a Cloudflare Turnstile widget with the document's `sitekey`. A
  service rejects a missing or failed check with `403 antispam_failed`. An app that does not support
  the service's type cannot sign up there and SHOULD say so.
- The service answers `409 email_taken` if the email has an account and `409 key_taken` if the key
  has one. A pending sign-up ([`verify`](#verify)) is not an account and counts for neither.
- On success the service stores the email, the hash of the auth secret, the encrypted account key,
  and the public key, and answers `200 { "token": "<token>" }`.
- A service that verifies email addresses instead answers `202 { "verification": "email" }` and
  holds the sign-up as pending until [`verify`](#verify) completes it.

#### `verify`

A service that verifies email addresses holds a `signup`, or a `credentials` request that changes
the email, as **pending**: it answers `202 { "verification": "email" }` and sends a code to the
email address. The code is 8 to 64 bytes from `A`–`Z`, `a`–`z`, and `0`–`9`, and belongs to
that one pending request. A service MUST generate each code with a cryptographically secure random
generator, with at least 40 bits of entropy, for example 8 characters from a 32-character alphabet:
anyone can start a pending request for any email, so the code is all that stands between a third
party and the address. The user enters the code in the app, which sends `verify` with the same
`email` and `authSecret` as the pending request.

- The service completes the pending request for that email whose auth secret and code both match,
  and answers `200 { "token": "<token>" }`: it creates the account, or applies the credentials
  change and revokes every earlier token of the account.
- Anything else answers `401 invalid_code`. A service MUST discard a pending request after at most
  10 wrong codes; a request that replaces it starts with a new code, and SHOULD discard one that is not completed within 24 hours.
- A pending request MUST NOT be completed in any other way. An email MAY carry a link that hands the
  code to the app, but following a link alone completes nothing: whoever completes a request has to
  hold both the code, which proves the address, and the auth secret, which proves they made the
  request.
- A pending request issues no token, revokes nothing, and changes nothing: a pending sign-up is not
  an account, and an account with a pending credentials change keeps its email, auth secret,
  encrypted account key, and tokens. `login` with the email and auth secret of a pending sign-up
  answers `403 email_unverified`.
- A pending request holds neither its email nor its key against other requests. A service MAY hold
  several pending requests for one email. When `verify` completes one, the service MUST check again
  that no other account has the email, and for a sign-up the key, and answer `409 email_taken` or
  `409 key_taken` if one does. It MUST then discard every other pending request for that email, and
  every other pending sign-up for that key.
- Repeating `signup` or `credentials` with the same email and key replaces the pending request and
  sends a new code.

For a pending sign-up, an app MUST tell the user that the account does not exist until the code is
entered. The account key is already on the device, so the app can use it meanwhile. For a pending
credentials change, the app tells the user that the change waits for the code and that the earlier
email and password still work. While the device holds a key from a
pending sign-up, the app SHOULD NOT start a sign-up for that email with a new key: it offers to send
the code again instead.

#### `login`

Checks the auth secret for the email and returns a new token and the encrypted account key:
`200 { "token": "<token>", "encryptedKey": { ... } }`.

- An unknown email and a wrong auth secret MUST both answer `401 invalid_login`, and the service
  SHOULD make them take the same time.
- `403 email_unverified` and `403 account_disabled` MUST be answered only after the auth secret
  checked out, so that they say nothing about an email to someone without its password.
- Each login issues a separate token, one per device.

The app decrypts the key with the wrapping key it derived from the same email and password, and
from then on signs as the account address.

If the device already holds a key for that email at that service and `login` returns a different
key, the app MUST NOT replace the key on the device silently. It MUST tell the user that the account
is bound to another key, and MUST keep the earlier key available for export. This happens when the
user signed up more than once, with different keys, and verified another sign-up.

```mermaid
sequenceDiagram
    participant U as User
    participant A as App on a new device
    participant S as Account service
    U->>A: email and password
    A->>A: Argon2id, then HKDF: auth secret and wrapping key
    A->>S: login { email, authSecret }
    S-->>A: { token, encryptedKey }
    A->>A: AES-256-GCM: account key
    Note over A: signs as the account address and finds the profile there
```

#### `logout`

Revokes the token in the `authorization` header and answers `200 {}`, also when the token is unknown
or already revoked. The app MUST discard the token. It MAY keep the account key on the device, for
example to return to the same history at the next login.

#### `credentials`

Replaces the account's email, auth secret, and encrypted account key. The account is the one bound
to the key that signed `keyProof` (action `credentials`); the service answers `404 no_account` if
there is none. The request serves three cases:

- changing the password, with the same email;
- changing the email, which changes the salt and therefore requires new secrets;
- recovery after a forgotten password, from a key backup ([Key backup and recovery](#key-backup-and-recovery)).

`email`, `authSecret`, and `encryptedKey` are built from the new email and password exactly as at
sign-up. The service answers `409 email_taken` if another account has the email. On success it
revokes every token of the account and answers `200 { "token": "<token>" }`. A service that verifies
email addresses MUST instead answer `202 { "verification": "email" }` when the email changes; the
change then takes effect, and tokens are revoked, only when [`verify`](#verify) completes it. When a
credentials change takes effect, through `200` or through `verify`, the service MUST discard every
other pending `credentials` request of the account.

#### `delete`

Deletes the account bound to the key that signed `keyProof` (action `delete`), with its email, auth
secret hash, encrypted account key, tokens, and pending `credentials` requests, and answers `200 {}`, or `404 no_account` if there is
none. What happens to communities the service hosts for the account is the service's policy. Their
identities stay with their anchor keys ([BSIP-11](./bsip-11.md)).

#### Error codes

| Status | `error` | Meaning |
| --- | --- | --- |
| 400 | `invalid_request` | The body or a member is malformed. |
| 400 | `invalid_email` | The email is not a normalized email. |
| 401 | `invalid_challenge` | The challenge is unknown, expired, or spent. |
| 401 | `invalid_signature` | The key proof does not verify. |
| 401 | `invalid_login` | Unknown email or wrong auth secret. |
| 401 | `invalid_code` | No pending request matches the email, auth secret, and code. |
| 403 | `antispam_failed` | The sign-up check is missing or failed. |
| 403 | `email_unverified` | The email is not verified yet. |
| 403 | `account_disabled` | The service disabled the account. |
| 404 | `no_account` | No account is bound to the proven key. |
| 409 | `email_taken` | Another account has the email. |
| 409 | `key_taken` | Another account has the key. |
| 429 | `rate_limited` | Too many requests. |

A service MAY use other codes. An app treats a code it does not know as a generic failure.

### Tokens

A token is an opaque string of 16 to 256 bytes from `A`–`Z`, `a`–`z`, `0`–`9`, `-`, and `_`, so
that it fits in a URL path. A service MUST generate each token with a cryptographically secure random
generator, with at least 128 bits of entropy. A token authorizes `logout` and whatever the service attaches to the
account, such as [hosting](#hosting). It does not authorize `credentials` or `delete`, which need a
key proof.

- `login` and `verify` each issue a new token, as do `signup` and `credentials` when they answer
  `200`. A `202` answer issues no token and revokes nothing. `logout` revokes the token presented. A
  credentials change revokes all of the account's tokens when it takes effect, and so does `delete`.
- A disabled account gets no token from any endpoint. Disabling an account revokes its tokens, and
  `credentials` and `verify` answer `403 account_disabled` for it, as `login` does, once the key
  proof or the auth secret and code checked out.
- An app MUST send a token only to the service's `api` and `node`, and SHOULD store it as it stores
  the account key.

### Key backup and recovery

The key backup is the bare key. An app:

1. MUST let a logged-in user export the bare key at any time, without a request to the service.
2. MUST offer the export when it creates an account, and SHOULD remind a user who has not exported
   it.
3. MUST let the user import a bare key.

A user who forgets the password recovers with the backup. The app imports the bare key, which
restores the identity and lets the user publish at once, then sends `credentials` with a key proof,
the user's email, and secrets derived from a new password, which restores the email login. Without
the backup and the password, nobody can recover the key; the user can create a new account with a new
key, which is a new identity with a new profile.

### Hosting

A service MAY attach hosting to accounts: running the account's profile, and communities the user
creates, on the node named by `node`.

- A service that offers hosting MUST name `node` and MUST accept the account's token as that node's
  auth key ([BSIP-17](./bsip-17.md#connection-and-authentication)): the app connects to `node`
  followed by `/` and the token. BSIP-17 gives an auth key access to every method, so a node shared
  by several accounts MUST itself limit each token to the communities of its account. A community
  belongs to the account whose token created it, not to that token: every valid token of the
  account, including one issued on another device or after `credentials`, MUST give the same access
  to all of the account's communities. Quotas and which communities an account may create are the
  service's policy.
- BSIP-17 checks an auth key only when a connection opens. When a token is revoked, the node MUST
  close every connection that was opened with it and refuse it afterwards.
- **Profile.** The app creates the profile on the node as a delegated community
  ([BSIP-11](./bsip-11.md)) with `anchor: { publicKey: <account address> }`, configured as
  [BSIP-14](./bsip-14.md) specifies. The node generates the minter key. The app signs the anchor
  record with the account key on the device and hands it to the node with `publishAnchorRecord`
  ([BSIP-17](./bsip-17.md#running-local-communities)). Any device logged in to the account holds the
  key, so any of them can re-sign the anchor record before it lapses
  ([BSIP-11](./bsip-11.md#setting-up-and-rotating-a-minter)).
- **Other communities.** For each other community the user creates on the node, the app generates a
  new anchor key on the device, creates the community with that anchor, and signs its anchor record
  the same way. The account key MUST NOT be the anchor of any community but the profile: a key has
  one address.
- The app MUST NOT send the account key or any anchor key to the node or to the service, and the
  service MUST NOT ask for them ([BSIP-14](./bsip-14.md#identity-and-address)).
- Hosting is replaceable. The user moves a community to another node by pointing its anchor at a new
  minter there ([BSIP-11](./bsip-11.md#minter-rotation-and-key-migration)), without changing the
  account or the community's address. An account at one service can use hosting from another
  service, from the user's own node ([Own node](#own-node)), or none.

The anchor keys of communities other than the profile are not part of the account, and logging in
does not restore them ([Open questions](#open-questions)).

### Own node

A user's own node is any [BSIP-17](./bsip-17.md) node the user has a URL and auth key for, such as
one they run themselves. An account is a convenience, never the only way to use an app. An app:

1. MUST let the user set their own node by its URL and auth key, and SHOULD offer that outside the
   main sign-in form, for example in advanced settings.
2. MUST let the user publish with an imported key ([Key backup and recovery](#key-backup-and-recovery))
   through their own node without an account at any service.
3. MUST, when the user is logged in to an account and has set their own node, run the profile and
   the communities the user creates on that node instead of the service's `node`, in the way
   [Hosting](#hosting) describes: anchor records signed on the device, and no key sent to the node. A
   profile already running on another node moves by minter rotation
   ([BSIP-11](./bsip-11.md#minter-rotation-and-key-migration)) and keeps its address. The account
   stays at the service and still restores the key on other devices.
4. MUST NOT send the account's token to the user's own node ([Tokens](#tokens)), and SHOULD store the
   node's auth key as it stores the account key, because BSIP-17 gives an auth key access to every
   method.

### Test vectors

[`assets/bsip-26/account-vectors.json`](../assets/bsip-26/account-vectors.json) has two cases, one with
non-ASCII characters in the email and an NFD password; `assets/verify-vectors.mjs` re-checks them.
The first, with test values only:

| Value | Test value |
| --- | --- |
| email as typed | `"  Alice@Example.COM "` |
| normalized email | `alice@example.com` |
| password | `correct horse battery staple` |
| salt (UTF-8) | `bitsocial-account-v1:alice@example.com` |
| master key (hex) | `adb89781e241cab156913991a9255ffc7c2d91c0147ecb9e737fc402f452c007` |
| auth secret | `fFTKoVH1zIJmQ8neDfU9DXe3BSkrdbaex9uu38Fb88A` |
| wrapping key (hex) | `6622b0cab122cec4d11466cb52376969085b178ec10f4708679bccfa7b7dff24` |
| account private key (bare key) | `AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE` |
| account address | `12D3KooWK99VoVxNE7XzyBwXEzW7xhK7Gpv85r9F3V3fyKSUKPH5` |
| `iv` (hex, fixed for the vector) | `000102030405060708090a0b` |

The encrypted account key is the example in [Encrypted account key](#encrypted-account-key), and the
key proof is the example in [Key proofs](#key-proofs).

## Rationale

- **The service checks a secret it cannot use.** Both values come from one Argon2id run, through
  HKDF with different info strings, so the auth secret the service sees reveals nothing about the
  wrapping key. The service can verify a login and hand back the encrypted key without being able to
  open it.
- **Argon2id, not PBKDF2.** The encrypted account key lets whoever holds the service's database,
  its operator or anyone who breaches it, test passwords offline at the cost of one key derivation
  each. The derivation is the only defense, and PBKDF2-SHA256 is cheap to run in parallel on GPUs.
  Argon2id makes each guess cost 64 MiB of memory. The parameters are the second recommended option
  of RFC 9106, which suits phones and browsers; the first recommended option uses 2 GiB. The price is
  a dependency: WebCrypto has no Argon2, so web apps need a WebAssembly implementation and native
  apps a native one.
- **Fixed parameters.** If a service chose the parameters, a hostile service could lower them for
  an account, receive an auth secret derived cheaply, and recover the password from it. Fixing the
  parameters removes that attack and a request. Raising them later is a new scheme.
- **The email is the salt.** A deterministic salt needs no request before login, so login cannot
  reveal whether an email has an account, and the same password gives different secrets for
  different emails. An attacker can start guessing against a known email before a breach, but each
  guess still costs a full derivation per email. A changed email means new secrets, which
  `credentials` carries.
- **Secrets do not name the service.** Binding the derivation to the service would stop a service
  from logging in elsewhere with a reused password, but every account would break when a service
  changes its host name. The reuse risk is in [Security Considerations](#security-considerations).
- **A key proof at sign-up.** Without it, anyone could bind another author's public key to an email
  and block that author's sign-up, or claim hosting tied to their profile.
- **No password reset.** A reset that gives back the key needs someone other than the user to hold
  the key or a secret that opens it, which is custody. A reset signed by the key keeps control with
  whoever holds the key.
- **One account per service, one identity everywhere.** The account is a lock box at one service;
  the identity is the key, which works in every app and with every node.
- **HTTPS and JSON, no cookies.** Any app can call the API: a web app on any origin, a native app, or
  a desktop app. Bearer tokens are not sent automatically by browsers, so there is no cross-site
  request forgery to defend against, and an origin allowlist would stop only web apps, not other
  clients.
- **Hosting through delegation.** BSIP-11 and BSIP-14 already let a node run a community whose
  identity key it never holds. Reusing them keeps hosting replaceable and adds no mechanism.
- **The user's own node is required.** An account makes one identity convenient across apps; it
  must not become the gate to them. A user who runs a node, or wants no account, keeps full use of
  every app that implements this BSIP, and no service becomes the only way to publish from it.
- **A discovery document.** A user can type one host name; the API and the node can live elsewhere
  and move without changing it.
- **Application category.** Accounts are opt-in. An app that does not implement them, or a user who
  only imports a key, interoperates with the rest of the network unchanged.

## Backwards Compatibility

This BSIP adds no record or wire field. Publications signed with an account key are ordinary
publications.

Seedit's sign-in implements a prerelease of this scheme, which differs from it: it derives the
master key with PBKDF2-SHA256 at 600,000 iterations, uses different salt and info strings, and signs
a different key-proof message. Accounts created with it cannot log in under this BSIP and must be
created again. As of this draft only test accounts exist. Once apps ship accounts to users, any
change to the derivation, its parameters, or its strings locks every existing account out, so they
have to be settled before release.

## Reference Implementation

Non-normative. Seedit's sign-in implements the prerelease described in
[Backwards Compatibility](#backwards-compatibility) and is to be updated to this BSIP. No account
service implementation is public yet. The test vectors are checked with Node built-ins by
[`assets/verify-vectors.mjs`](../assets/verify-vectors.mjs).

The derivation in a browser, with WebCrypto and any Argon2id implementation. It leaves out the
email's length and syntax checks:

```js
const enc = new TextEncoder();
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// `ranges` is the `ranges` array of assets/bsip-26/unicode-16.0-assigned.json. A code point passes
// only if Unicode 16.0 assigns it and this runtime's own Unicode data knows it too.
const supported = (text, ranges) => [...text].every((ch) =>
  !/\p{Cn}/u.test(ch) && ranges.some(([first, last]) => ch.codePointAt(0) >= first && ch.codePointAt(0) <= last));

async function deriveAccountSecrets(email, password, argon2id, ranges) {
  const normalized = email.normalize('NFC').trim().toLowerCase().normalize('NFC');
  if (!supported(email, ranges) || !supported(normalized, ranges)) throw new Error('invalid email');
  if (!supported(password, ranges)) throw new Error('invalid password');
  const master = await argon2id({
    password: enc.encode(password.normalize('NFC')),
    salt: enc.encode(`bitsocial-account-v1:${normalized}`),
    memoryKiB: 65536, passes: 3, parallelism: 4, tagLength: 32,
  });
  const ikm = await crypto.subtle.importKey('raw', master, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const hkdf = (info) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode(info) });
  const authSecret = b64url(new Uint8Array(await crypto.subtle.deriveBits(hkdf('bitsocial-account-v1:auth'), ikm, 256)));
  const wrapKey = await crypto.subtle.deriveKey(hkdf('bitsocial-account-v1:key-wrap'), ikm,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { email: normalized, authSecret, wrapKey };
}
```

## Security Considerations

- **A hostile service.** The service holds the encrypted account key and can test passwords against
  it offline, as can anyone who copies its database. A weak password loses the key; the derivation
  only raises the cost of each guess. The service cannot sign as the user, change their credentials,
  or learn the key without guessing the password. It can refuse logins, delete the account, or stop
  hosting, which is why the backup exists and why hosting is replaceable.
- **Password reuse.** The auth secret depends only on the email and the password. A user who uses
  the same email and password at two services lets each log in at the other and obtain a token there,
  though not open the key or change credentials. A password reused on another site that leaks lets
  anyone who knows the email log in and open the key. Apps SHOULD encourage a unique password.
- **Downgrade.** There are no negotiated parameters, so a service cannot make an app derive cheaply.
  An app MUST NOT accept parameters, salts, or info strings from a service.
- **Stolen tokens.** A token is a bearer credential that works until it is revoked. It gives what
  the service attaches to the account, such as control of hosted communities on the node, but not
  the key, and it cannot change credentials or delete the account. BSIP-17 carries the token in the
  connection URL, so nodes and proxies SHOULD NOT log request paths.
- **Key proof replay.** A proof names one action, one service by its `api` URL, and one single-use
  challenge, so it cannot be replayed at another endpoint, at another service, or twice. It does not
  cover the request body: the only party that accepts the proof is the service that issued the
  challenge, which receives the body in the same request. The message is UTF-8
  text beginning with `bitsocial-account-v1`. A signed publication is a CBOR map
  ([BSIP-2](./bsip-2.md#signatures)), whose first byte is in `0xA0`–`0xBF`, so a key proof cannot be
  read as a publication or the reverse.
- **Abuse and spam.** Accounts cost nothing to create, and a service that attaches hosting lets each
  one claim resources. `antispam`, rate limits, one account per email and per key, and the service's
  own quotas limit this. Sign-up answers `email_taken`, so it reveals whether an email has an
  account; `login` does not. A service that does not verify emails lets anyone register an address
  they do not own, which blocks its owner from signing up there with it. At a service that verifies,
  a pending sign-up blocks nobody, and it becomes an account only when the code mailed to the
  address is entered in an app that holds the matching auth secret. A third party therefore cannot
  hold an address, and cannot get its owner to confirm the third party's sign-up: the owner's app
  sends the owner's auth secret, which does not match. A user who signs up twice with two keys keeps
  only the key of the sign-up they verify as the account's key; the other key still works, but
  logging in no longer restores it ([`login`](#login)). Services SHOULD verify
  email addresses.
- **Privacy and metadata exposure.** The service links an email address, often tied to a real name,
  to the account address, which is the user's public author identity, and sees the addresses and
  times of logins. Apps SHOULD tell users this at sign-up. A user who wants to keep the two apart can
  use a separate email or no account. The `label` tells the service which app the user logs in from.
- **Backups.** The bare key is unencrypted. Whoever finds a backup has the identity, permanently,
  because an author key cannot be rotated ([BSIP-14](./bsip-14.md#key-lifetime)).
- **Shared devices.** An app that keeps the account key after `logout` lets the next person on the
  device publish as the user. Apps SHOULD let the user remove the key at logout.
- **Phishing.** An app that is not what it claims receives the password and can derive everything.
  This BSIP cannot prevent it: the user has to trust the app with the password, as with any login
  form.
- **Resource cost.** Every sign-up, login, and credentials change costs the device 64 MiB of memory
  and three Argon2id passes, which can take seconds on low-end phones and can fail in a web view
  with little memory. The service stores a few hundred bytes per account and checks a hash per login.
  Because each guess already costs a full Argon2id run on the client side, the service can hash the
  auth secret with a fast hash such as SHA-256, so floods of logins cost it little.

## Open questions

These are listed for discussion and not decided by this draft.

- **Google sign-in.** Signing in with Google gives no password, so there is nothing to derive the
  wrapping key from. What it unlocks is open:
  - only a token, with the key staying on the device or imported from a backup;
  - a token plus a separate passphrase that the app derives the wrapping key from;
  - passkeys with the WebAuthn PRF extension, which can supply a wrapping secret that syncs between
    devices without a password, at the cost of a second encrypted copy of the key per passkey.

  A wrapping key held by the service, or by Google, would be custody and is excluded by this BSIP.
  Whatever is chosen, a Google sign-in for an email that already has an account must never rebind the
  account to another key or replace its credentials, or it becomes a way to take over accounts.
- **BSIP-23.** [BSIP-23](https://github.com/bitsocialnet/BSIPs/pull/66), still a pull request,
  allows the author key to leave the device only for an opt-in backup service that is off by default,
  is not a condition of use, and gets the key encrypted under a secret the user holds. An account
  uploads the encrypted key at sign-up by design. [Own node](#own-node) keeps a path without an
  account in every app, so an account is not a condition of using the app, though a service may
  require one to host on its node, as Seedit's default node does. Whether BSIP-23 names account
  services as a permitted backup, with signing up as the opt-in, is open. The bare key of this BSIP is
  the encoding BSIP-23 already requires for export; its open question on a shared account file could
  also carry the service host and email.
- **A shared default service.** Logging in from another app works only when both apps use the same
  service, so apps that present the login under one name have to ship the same default. Whether
  apps from different developers should agree on a default, or on a list, and how a user who picked
  another service is told which one their account is at, are open.
- **Anchor keys of other communities.** The account restores the profile on any device, but not the
  anchor keys of communities the user created, which must re-sign their anchor records before they
  lapse. They could be derived from the account key, for example with HKDF and an index, or stored
  encrypted under the wrapping key as a second blob.
- **Sign-up checks other apps can pass.** A Turnstile site key accepts tokens only from the host
  names its owner lists, so a service that requires it accepts sign-ups only from apps it lists.
  A proof of work or a [BSIP-4](./bsip-4.md) style challenge would not tie sign-up to listed apps.
- **Parameters on low-end devices.** The Argon2id cost has to be measured in apps on low-end phones
  and in mobile web views before this BSIP leaves Draft, because changing it after release locks out
  existing accounts.

## Copyright

Copyright and related rights waived via [CC0](../LICENSE.md).
