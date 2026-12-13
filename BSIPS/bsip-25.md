---
bsip: 25
title: Wordfilter (wordfilter/v1)
description: How a community publishes word replacements, how clients apply them before signing, and how the community checks them.
author: Rinse (@Rinse12), Tommaso Casaburi (@tomcasaburi)
discussions-to: https://github.com/bitsocialnet/BSIPs/issues/89
status: Draft
type: Standards Track
category: Application
created: 2026-12-09
requires: 3, 4
---

## Abstract

A community publishes a list of literal replacements, for example `cloud` becomes `butt`. A
publishing client applies them to the author's text before it signs the publication, so the signed
record, its CID and what every client shows contain `butt`, and the original text is never sent. The
community does not rewrite anything. It rejects a publication that still contains a word it filters.

This BSIP specifies that arrangement as a contract named `wordfilter/v1`: the options a community
publishes, which fields they apply to, how text is matched, the check a community makes, the
replacement a client makes, how a client combines several wordfilter challenges, and the fixed
limits that bound what a community can make a client do.

This BSIP defines `wordfilter/v1` only. A later version is a different contract and is specified in
its own BSIP.

## Motivation

On server-hosted forums the server owns the text and rewrites it when a post is submitted. A
community cannot do that. The author signs the publication, and the signature covers its text
([BSIP-2](./bsip-2.md#signatures)). A community that changed the text would break the signature, and
every client would reject the publication as forged. So the replacement has to happen where the
signing key is, in the publishing client. The community can only accept or reject, and this contract
turns that into a proof that a filter was applied.

That takes two programs written by different people, the community's challenge and the publishing
client. Without a shared specification:

- **A client cannot tell that a community filters words.** The community record does not name the
  challenge implementation behind an entry of `challenges`
  ([BSIP-3](./bsip-3.md#anti-spam-configuration)). Only the options the owner chose to publish are
  visible, so the signal has to be an agreed option key.
- **A client and a community that match text differently reject posts no one can fix.** If the
  community treats the Kelvin sign `K` (U+212A) as `k` and the client does not, the client leaves it
  in, the community rejects the post, and retrying changes nothing.
- **A hostile community can stall clients.** Replacement rules can be built to grow the text on every
  pass or to cycle forever. Each client that guards against this with its own limits accepts
  different texts from the others.

## Specification

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT",
"RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as
described in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) and
[RFC 8174](https://www.rfc-editor.org/rfc/rfc8174).

### Terminology

- **Wordfilter challenge**: an entry of a community's `challenges` array
  ([BSIP-3](./bsip-3.md#anti-spam-configuration)) whose `publicOptions` has the key
  `wordfilter/v1/rules`. A community can have more than one.
- **Rule**: an object `{ "src": string, "dst": string }`. `src` is the text to find and `dst` is what
  replaces it. An empty `dst` deletes the match.
- **Rule set**: the rules of one wordfilter challenge, in array order.
- **Field path**: a string naming one string field of a publication, defined in
  [Field paths](#field-paths).
- **Field set**: the field paths a wordfilter challenge applies to.
- **Pass**: one application of every rule of a list, in order, to a text
  ([Applying rules](#applying-rules)).
- **Length**: the number of bytes of a string encoded as UTF-8.
- **Well-formed**: a string is well-formed when it is a sequence of Unicode code points, with no lone
  UTF-16 surrogate.

### Identifying the contract

A community that filters words publishes these `publicOptions` on its wordfilter challenge. Option
values are strings ([BSIP-3](./bsip-3.md#anti-spam-configuration)) that hold JSON text.

| Public option | Required | Value |
| --- | --- | --- |
| `wordfilter/v1/rules` | yes | JSON text of an array of rules |
| `wordfilter/v1/fieldNames` | no | JSON text of an array of field paths. When absent, the field set is the [default field set](#default-field-set) |

The key `wordfilter/v1/rules` is what identifies the contract. A community MUST NOT publish it on a
challenge that does not apply the rules of this BSIP. The descriptor's other members, including
`type` and `description`, say nothing about word filtering, and a client MUST NOT use them, or any
name of an implementation, to decide whether a community filters words.

A community MUST publish `wordfilter/v1/rules`. A community whose wordfilter challenge checks a field
set other than the default set MUST publish `wordfilter/v1/fieldNames`. A client cannot satisfy rules
it cannot read, or fields it does not know are checked.

Other options of a wordfilter challenge, such as the message a community returns when it rejects a
publication, are not part of this contract. No client needs them, and an implementation names and
shapes them as it likes.

### Rules

The value of `wordfilter/v1/rules` is a JSON array of rules. A rule object MAY have other members, and
a client MUST ignore them.

A community MUST NOT publish a rule set in which:

- the value is not a JSON array, or an element is not an object whose `src` and `dst` are strings;
- a `src` is empty;
- a `src` or `dst` is not well-formed. JSON can spell a lone surrogate as an escape such as `\ud800`;
- a `dst` contains a `src` ([Matching](#matching)) of the same rule set, or of another wordfilter
  challenge whose field set shares a field path with this one. Some of the rule sets this forbids
  settle, such as `cloud → butt` with `butt → bum`, but it covers every rule set that loops on any
  text containing a word, a `dst` that contains its own `src` or a chain of rules that leads back
  to its start, and it is easy to check when settings are saved. It does not cover a replacement
  that forms a `src` together with the text around it, which the [limits](#limits) handle. A
  community can often replace a chain with one rule, such as `cloud → bum`, though not always with
  the same result: with `a → bb` and `bb → c`, `aba` becomes `ccb`, and with `a → c` alone it
  becomes `cbc`.

A community SHOULD NOT publish two rules whose `src` values match each other and that a client
combines for the same field ([Combining challenges](#combining-challenges)), whether in one rule set
or in two challenges whose field sets share a path. The second applies only to an occurrence that a
replacement of the first forms with the text around it, as `ab → a` then `ab → x` turn `abb` into
`ab` and then `x`, which is rarely what the community meant. Rules for different fields never meet,
so the same `src` in each is fine.

A community MAY limit the length of `src` and `dst`.

The rules of all the community's wordfilter challenges together MUST NOT number more than 256. The
limit is on the total because a client combines every challenge's rules
([Combining challenges](#combining-challenges)), and a limit per challenge would let a community add
challenges without end.

### Field paths

A field path is a non-empty string of segments separated by `.`. It is resolved against the
**publication map** of a challenge request: an object whose single member is the request's
publication, under the key that carries it in the request
([BSIP-4](./bsip-4.md#the-exchange)): `comment` ([BSIP-2](./bsip-2.md)), `vote`
([BSIP-6](./bsip-6.md)), `commentEdit` ([BSIP-7](./bsip-7.md)), `commentModeration`
([BSIP-8](./bsip-8.md)) or `communityEdit` ([BSIP-9](./bsip-9.md)). The first segment therefore
names the publication type, and the rest is the path inside the publication as it is on the wire.

To resolve a path, start at the publication map and, for each segment in order, take the member of the
current value with that name. In a JSON array, a segment that is an index written in decimal without
leading zeros (`0`, `1`, ...) takes the element at that index, so `comment.flairs.1.text` is the `text`
of the second flair. When the current value is not a JSON object or array, or has no such member or
element, the path is **absent**. Only the members of the JSON value count, never ones a language adds
to it, such as an array's length. The path's value is what remains after the last segment. A path
names one element, so filtering every element of an array takes one path per index.

A path whose first segment is not the type of the request's publication is absent on that request:
`commentEdit.content` never sees a new comment, and `comment.content` never sees an edit. This BSIP
fixes no list of publication types. A client ignores a path whose type it does not publish, and an
implementation MAY reject, when its settings are saved, a path whose first segment it does not
recognize.

Moderator and owner text is reached the same way. The moderation's reason is
`commentModeration.commentModeration.reason`, and a community edit's title is
`communityEdit.communityEdit.title`. The doubled segment is the wire shape: the publication's fields
sit under a member with the same name as its type.

The value of `wordfilter/v1/fieldNames` is a JSON array of field paths. A community MUST NOT publish a
value that is not a JSON array of non-empty strings.

A community SHOULD name only fields that hold text a person writes. A client filters whatever string
a path names, so a path to a field that refers to something else, such as `comment.quotedCids.0` or
`comment.link`, lets a rule change what the publication refers to: a rule that turns one CID into
another makes the reply quote a different comment
([Security Considerations](#security-considerations)).

### Default field set

When a wordfilter challenge does not publish `wordfilter/v1/fieldNames`, its field set is:

| Publication type | Paths |
| --- | --- |
| `comment` | `comment.content`, `comment.title`, `comment.author.displayName` |
| `commentEdit` | `commentEdit.content`, `commentEdit.reason`, `commentEdit.author.displayName` |
| `vote` | `vote.author.displayName` |

The default set covers the text an ordinary author publishes. Moderator and owner text is checked only
when a community names it in `wordfilter/v1/fieldNames`.

### Matching

Text is matched literally. A `src` is never a pattern: `a.c` matches the three characters `a.c` and
nothing else.

Matching is case-insensitive under Unicode simple case folding. A code point's simple folding is its
mapping with status C or S in
[`CaseFolding.txt` of Unicode 16.0](https://www.unicode.org/Public/16.0.0/ucd/CaseFolding.txt), or the
code point itself when it has no such mapping, and two code points match when their simple foldings
are equal. A
string **contains** a `src` when some run of consecutive code points in it matches the code points of
`src` one for one. Simple folding maps one code point to one code point, so a match always has as
many code points as `src`.

For example, `CLOUD` and `Cloud` contain `cloud`; `Kat` with the Kelvin sign (U+212A) contains `kat`;
`ſpam` with the long s (U+017F) contains `spam`. `İ` (U+0130) has only a full folding, so it matches
nothing but itself, and `İstanbul` does not contain `i`.

Implementations SHOULD use the Unicode 16.0 table. One whose Unicode data is of another version
differs only on code points whose simple folding is not the same in both versions. When the
community folds such a code point and the client does not, the client leaves it in and the community
rejects the publication. The difference costs a rejection and never lets a filtered word through.

No other normalization is applied. Unicode normalization forms, compatibility mappings, confusable
characters, whitespace and zero-width characters are compared as they are.

In JavaScript, a `RegExp` built from `src` with its metacharacters escaped and the flags `iu` tests
exactly this. The flag `i` without `u`, and `toLowerCase()`, do not.

### The community check

A community MUST reject a publication when, for any of its wordfilter challenges that applies to the
publication, any path of that challenge's field set resolves to a string that contains any `src` of
that challenge's rule set. Otherwise the wordfilter challenge succeeds. Each wordfilter challenge
checks its own rules against its own field set. A wordfilter challenge does not apply to a publication
whose author it excludes ([BSIP-3](./bsip-3.md#anti-spam-configuration)), and the community does not
check that challenge's rules on it.

An absent path, and a path whose value is not a string, MUST NOT cause a rejection. A vote has no
`content`, and a path naming another publication type is absent on every request of this type.

The check needs no answer from the author. A community decides it from the publication alone and does
not send a `CHALLENGE` for it ([BSIP-4](./bsip-4.md#the-exchange)).

A community whose settings for a wordfilter challenge cannot be read SHOULD reject every publication
that challenge applies to, rather than accept them. A filter that silently stops filtering is the
failure this contract exists to prevent.

### Clients

A client that publishes to a community that has a wordfilter challenge SHOULD apply the rules before
it creates and signs the publication, as this section describes. A client that does not is not
broken, but the community rejects any of its publications that contain a filtered word.

#### Reading the rules

A client SHOULD read the rules when the author publishes, from the latest community record it has, not
when it loads the community. Readers never need the rules, and a hostile record then costs only the
authors who post to it.

A client reads the wordfilter challenges in `challenges` array order. It MUST skip a wordfilter
challenge, both its rules and its field set, when:

- `wordfilter/v1/rules` is not JSON text of an array whose elements are all objects with a non-empty
  well-formed string `src` and a well-formed string `dst`; or
- `wordfilter/v1/fieldNames` is present and is not JSON text of an array of strings.

When the challenges it did not skip have more than 256 rules in total, the client MUST skip all of
them. A client MUST NOT fail to load or display a community because of its wordfilter challenges. A
skipped challenge costs the filter, not the board: the worst that follows is a rejection.

A client is not required to check the other rules of [Rules](#rules). In particular it does not need
to look for a `dst` containing a `src`: the [limits](#limits) stop any loop such rules cause.

A client applies the rules whatever the challenge's `exclude`
([BSIP-3](./bsip-3.md#anti-spam-configuration)) says. A client cannot always tell whether an exclude
item matches its author, and filtered text passes either way.

#### Combining challenges

For each field path whose value the client is about to publish as a string, the client collects the
rules of every wordfilter challenge it did not skip whose field set contains that path, concatenated in
challenge order and, within a challenge, in rule order. It applies that list to the field's value in
one call ([Applying rules](#applying-rules)). A field whose list is empty is left as it is.

The client MUST NOT apply the challenges one after another. A later challenge's replacement can bring
back an earlier challenge's `src`, which the earlier challenge then rejects; only one call over the
combined list sees that interaction.

A client filters the paths of the field sets, and only those. When a community names a path the client
publishes but does not know the meaning of, the client filters it all the same: the community checks
exactly the configured paths.

#### Applying rules

A **pass** applies each rule of the list in order, each to the output of the one before. A rule
replaces every occurrence of its `src` in the text with its `dst`: occurrences are found from the start
of the text, left to right, without overlapping, and the search continues after the end of each match.
Text that a replacement inserts is not searched again by the same rule in the same pass.

The client repeats passes until a pass makes no replacement, and the text after that pass is the
result. A single pass is not enough: with the rules `ab → c` and `x → b`, the text `ax` becomes `ab`
after one pass, which still contains a filtered word. A pass in which no rule matched shows that the
text contains no `src`, which is exactly what the community checks.

The client MUST NOT stop at a pass that makes replacements but leaves the text as it was. Such a pass
does not show that no `src` is left: with `aa → ab` and `bb → ab`, a pass turns `aab` into `abb` and
then back into `aab`, which still contains `aa`.

The text and every `src` and `dst` are well-formed. A client MUST NOT apply the rules to a text that is
not, and does not publish it: a publication carrying such a string is rejected
([BSIP-4](./bsip-4.md#publication-acceptance)).

The client MUST stop and MUST NOT publish when any [limit](#limits) is reached. It SHOULD tell the
author that the community's rules could not be applied.

#### Limits

The limits are part of the contract. Every client applies the same ones, so that every client accepts
the same texts.

| Limit | Value | Counted |
| --- | --- | --- |
| Passes | 32 | Per call. A client runs at most 32 passes, and fails when the 32nd still makes a replacement |
| Replacements | 250,000 | Per call, across all passes and rules. Each occurrence replaced counts one |
| Length | 80,000 bytes | After every replacement, the UTF-8 length of the text with the replacements made so far |

A client MUST fail the call when the passes run out, when a replacement would be the 250,001st, or
when the text is longer than 80,000 bytes after a replacement. The length is in UTF-8 bytes and in no
other unit, so that every client stops at the same replacement. 80,000 bytes is the largest message
a publisher may send ([BSIP-4](./bsip-4.md#transport)). The limit is there to bound the client's memory
while it loops, and it has a cost: a text that grows past 80,000 bytes partway through and would have
shrunk again cannot be posted.

Real rule sets settle in one pass, or in a few when replacements join up with the text around them. A
text that has not settled in 32 passes is not published.

#### Publishing and rejection

The client MUST apply the rules before the publication is signed, so that no signature ever covers the
unfiltered text. The author is signing text they did not type, so a client SHOULD show the filtered
text before it publishes, or say afterwards that words were replaced.

The community's settings can be newer than the client's copy of its record. When a publication is
rejected, a client SHOULD refresh the community record, apply the rules again and let the author
retry. A client MUST NOT sign and send the newly filtered text without the author's consent: that would
publish text the author never saw.

### Example

A community has two wordfilter challenges, at indexes 0 and 2, with these public options:

```json
{
  "wordfilter/v1/rules": "[{\"src\":\"cloud\",\"dst\":\"butt\"},{\"src\":\"spamword\",\"dst\":\"\"}]"
}
```

```json
{
  "wordfilter/v1/rules": "[{\"src\":\"millennials\",\"dst\":\"snake people\"}]",
  "wordfilter/v1/fieldNames": "[\"comment.content\"]"
}
```

An author writes a post with the title `My Cloud` and the content `Millennials love the cloud spamword`.
For `comment.title`, only challenge 0 applies, and the title becomes `My butt`. For `comment.content`,
the list is `cloud → butt`, `spamword → ""`, `millennials → snake people`, and the content becomes
`snake people love the butt ` after one pass, which a second pass leaves unchanged. The client signs and
publishes those two strings, and both challenges accept them.

## Rationale

**An option key names the contract.** A community record does not carry the name of the challenge
implementation, only the options the owner published. A key of the form `<contract>/<version>/<name>`
([BSIP-3](./bsip-3.md#anti-spam-configuration)) lets any implementation claim the contract and lets a
client recognize it without knowing the implementation. The namespace holds exactly what a publishing
client must read; the rejection message comes back in the rejection itself, so it stays outside.

**The community checks and the client replaces.** The signature makes this the only arrangement that
works. The community's check is the strict half: it is cheap, it is what decides whether a text is
published, and it needs nothing from the client. The replacement is what a cooperating client does to
pass it.

**Literal rules.** The rules ship in a public record that every publishing client downloads and runs.
A pattern language would hand the community a way to make clients do expensive matching, and would
need every client to implement the same dialect.

**Simple case folding.** The client and the community must use the same comparison, or some text can
never pass. Simple folding maps each code point to one code point, so a match in the folded text is a
match of the same length in the original, which a replacement needs. It is the comparison of the
JavaScript `iu` flags, and other languages can reproduce it from one Unicode data file. Full folding
can turn one character into two, as `toLowerCase()` does to `İ`, and then a match no longer lines up
with the original text.

**No normalization.** Matching a normalized text can find a word, but normalization cannot be undone,
so it cannot say where in the original text to put the replacement. A filter that rewrites text cannot
also be evasion-resistant. A community that wants to block evasive spelling outright can add a
challenge that rejects and does not replace.

**Paths name the publication type.** `content` on a comment and `content` on a comment edit are the
same field today, but nothing guarantees they stay that way, and a bare `content` could not tell them
apart. Rooting paths at the publication map, rather than fixing a list of types, keeps the contract
working for publication types it does not know.

**Absent fields pass.** A vote has no `content`, and every path naming another type is absent on each
request. Treating absence as failure would reject every vote.

**Clients combine challenges per field.** A client that applied the challenges one at a time could
produce text that the first challenge rejects, after the second brings back its `src`. One call over the
combined list either settles on text every challenge accepts or reaches a limit.

**Clients skip, never fail.** A rule set a client cannot read costs the filter, and the community then
rejects with its own message. Refusing to load the community would let one bad option take down a
board.

**Fixed limits.** A limit taken from the text can be gamed: one based on the input rejects text that
grows before it settles, and one that follows the output lets a community make the client do work that
grows with the square of the length. Fixed numbers bound the worst case whatever the community
publishes, and fixed numbers in the contract mean every client accepts the same texts. The cost is
that a valid rule set that needs more than 32 passes for some text cannot post that text, for example
`ab → a` on `a` followed by 40 `b`s, and neither can a text on which valid rules cycle, as `aa → ab`
and `bb → ab` do on `aab`. Such texts are contrived, and every client refuses them in the same way. 250,000 replacements is three complete rewrites of the longest text a message can carry.
Without that limit, 256 one-character rules forming a cycle, ordered so that each pass rewrites every
character 128 times, cost 32 × 128 × 80,000 replacements, about 15 seconds.

**256 rules.** Real wordfilters are short lists. The limit bounds the scanning a client does for each
pass, and it is large enough that a community does not run into it.

**No loop check on clients.** The community must not publish a `dst` that contains a `src`, and an
implementation can check that when its settings are saved, for one challenge and across challenges. A
client that also checked would gain nothing: the limits bound its work whatever the rules are, and a
community that breaks the rule puts only its own board at risk.

**Clients ignore `exclude`, the community does not.** An excluded author skips the challenge, as for
every challenge ([BSIP-3](./bsip-3.md#anti-spam-configuration)), so a community can let its moderators
write a filtered word. A client cannot always evaluate an exclude item, for example one based on karma
it has not loaded, and filtering is harmless to an author who turns out to be excluded.

**Stopping on a pass with no replacement.** Comparing the text before and after a pass is the obvious
test, but replacements can undo each other within one pass. Counting replacements costs nothing, and a
pass with none is a proof that no `src` is left.

**Well-formed strings.** A lone surrogate has no UTF-8 encoding of its own, and two lone surrogates
that a replacement brings together become one code point of a different length. Requiring well-formed
text and rules keeps every client's byte count the same, and costs nothing, since a publication cannot
carry an ill-formed string.

**A pinned Unicode version.** Simple foldings are added in new Unicode versions, so two
implementations on different versions can disagree on whether a text contains a `src`. Naming one
version gives them something to agree on.

**Showing the filtered text is not required.** Some clients publish without a person reviewing each
publication, for example a bot that posts on a schedule. Requiring that the author see the text would
make every such client non-conforming. A client used by people who type their own posts is where
showing the text protects authors from rules that change their meaning, and this BSIP recommends it
there.

**One version per BSIP.** A change to the rule format, the matching or the limits changes which texts
pass. It therefore needs a new key, and a new key gets its own specification.

## Reference Implementation

[`@bitsocial/wordfilter-challenge`](https://github.com/bitsocialnet/wordfilter-challenge) 0.5.1, a
challenge for pkc-js. Its `validateChallengeSettings` enforces the rules of [Rules](#rules) when a
community's settings are saved, across all the community's wordfilter challenges, and also rejects a
`src` or `dst` longer than 384 bytes and a field path whose first segment is not one of the five
publication types of BSIP-4. It exports the client loop as `applyWordfilters`, with no dependencies, so
that a client can bundle it. Its README covers installation, settings and logs.

The loop, non-normatively, in JavaScript:

```js
const escapeRegExp = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Well-formed: no lone surrogate. With the u flag, \p{Cs} matches only an unpaired surrogate.
const isWellFormed = (str) => !/\p{Cs}/u.test(str);

// The UTF-8 byte length of a string, as Buffer.byteLength(text, "utf8") gives it.
const utf8Length = (text) => {
    let bytes = 0;
    for (let i = 0; i < text.length; i++) {
        const unit = text.charCodeAt(i);
        if (unit < 0x80) bytes += 1;
        else if (unit < 0x800) bytes += 2;
        else if (unit >= 0xd800 && unit < 0xdc00 && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
            bytes += 4;
            i++;
        } else bytes += 3;
    }
    return bytes;
};

function applyWordfilters(text, rules, maxPasses = 32, maxLength = 80_000, maxReplacements = 250_000) {
    // An absent field passes through, as it passes the community check.
    if (typeof text !== "string") return text;
    if (!isWellFormed(text) || !rules.every(({ src, dst }) => isWellFormed(src) && isWellFormed(dst))) {
        throw new Error("wordfilter text and rules must be well-formed Unicode");
    }
    const compiled = rules.map(({ src, dst }) => ({
        pattern: new RegExp(escapeRegExp(src), "giu"),
        dst,
        dstBytes: utf8Length(dst)
    }));
    // The text changes only by replacements, so adding each one's difference keeps the count exact.
    let bytes = utf8Length(text);
    // Counted up: a budget of Infinity is never used up, so counting down from it could not detect
    // a pass with no replacement.
    let replacements = 0;
    let out = text;
    for (let pass = 0; pass < maxPasses; pass++) {
        const before = replacements;
        out = compiled.reduce(
            (acc, { pattern, dst, dstBytes }) =>
                // A function, not a string: a string replacement would read `$&` in dst.
                acc.replace(pattern, (match) => {
                    bytes += dstBytes - utf8Length(match);
                    if (bytes > maxLength) throw new Error("wordfilter output exceeded the maximum length");
                    if (++replacements > maxReplacements) throw new Error("wordfilter rules made too many replacements");
                    return dst;
                }),
            out
        );
        // No replacement in a whole pass, so no src is left. An unchanged text would not prove that.
        if (replacements === before) return out;
    }
    throw new Error("wordfilter rules did not stabilize");
}
```

## Security Considerations

**A norm, not a boundary.** The filter stops authors who do not try to get around it. Spacing (`c l o
u d`), confusable characters (`clοud` with a Greek omicron), zero-width characters and any other change
to the spelling pass. A community SHOULD NOT rely on a wordfilter to keep a word out.

**The author signs text they did not type.** A community can publish rules that change the meaning of
what an author writes, for example one that deletes `not`. The signed record carries the replaced text
under the author's key. This is why a client should show the filtered text before it publishes, and
why it never re-signs after a rejection without asking. The same goes for a field that refers to
something else: a community that names `comment.quotedCids.0` can swap one CID for another, and the
signed reply then quotes a comment the author did not choose. A client that shows the author the
filtered publication, references included, lets them see this and decline.

**Abuse and spam.** A wordfilter challenge is not an anti-spam measure: it accepts every publication
that contains no filtered word. A hostile author can make the community check fail only for their own
publication.

**Privacy.** The rules are public. The original text never leaves the client, and the community sees
only the filtered publication. A rejection tells the author that some configured field contained some
filtered word; the community's other challenges and its own messages may say more.

**Resource cost.** The community check scans each configured field once per rule: at most 256 scans of a
publication of at most 40,000 bytes ([BSIP-4](./bsip-4.md#publication-acceptance)), a few milliseconds.
Settings validation compares rules pairwise across challenges, at most 256² comparisons, when settings
are saved. On the client, a hostile community can make each call run the loop to its limits: 32 passes
of 256 rules, and up to 250,000 replacements. The 80,000-byte limit applies to the text after a
replacement, so a scan covers at most 80,000 bytes or the author's own text, whichever is longer; only
the author decides how long that is. The time a call takes depends on the engine and the device. One
measurement with the reference implementation on Node.js took about 20 ms of replacing plus about 65 ms
for 256 rules to scan 80,000 bytes of text 32 times; these figures are an example, not a bound. The
limits apply per call, and a publish attempt makes one call for each string the client publishes at a
configured path ([Combining challenges](#combining-challenges)), so its cost is at most the cost of one
call at its limits times the number of those strings. The community chooses which paths are filtered,
but only the client decides which strings the publication carries, so a community cannot raise the
number of calls beyond the handful of text fields an author fills in. The work happens only when an
author publishes. A client that only reads a community never runs the rules.

## Copyright

Copyright and related rights waived via [CC0](../LICENSE.md).
