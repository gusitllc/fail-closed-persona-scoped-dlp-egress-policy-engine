# Fail-Closed, Persona-Scoped DLP Egress Policy Engine with Classification-Conditional Provider Steering

### A priority-ordered, database-backed egress DLP decision engine that keys redact/block policy to autonomous-AI-persona identity and emits per-decision provider steering, with a fully fail-closed policy lifecycle

| | |
|---|---|
| **Document type** | Technical Defensive Publication (public prior art) |
| **Title** | Fail-Closed, Persona-Scoped DLP Egress Policy Engine with Classification-Conditional Provider Steering |
| **Author** | Gustavo Assuncao, PhD |
| **Publisher** | Gus IT LLC (Florida, USA) |
| **Publication date** | 2026-07-03 |
| **Version** | 1.0 |
| **Classification** | Public |
| **License** | AGPL-3.0-or-later + commercial (contact gus@gusit.de) |
| **Deposit channel** | Public Git repository + defensive-publication archive |
| **Field** | OS kernel / LLM egress data-loss-prevention (DLP) |

## Abstract

This document discloses, with sufficient detail to enable a person of ordinary skill in the art to build it, an egress data-loss-prevention (DLP) policy engine that decides what outbound text an autonomous AI system is permitted to transmit to third-party language-model providers. The engine's distinguishing characteristic is that each policy is scoped jointly by three orthogonal dimensions — the internal pipeline **route**, the identity of the originating **AI persona**, and the human **user role** — and that a single first-match decision returns both a content **action** (allow, redact, block) and the **provider** that may receive the resulting text. Policies are stored in a relational database, evaluated in ascending priority order, and backed by a fail-closed lifecycle: an enforcing default policy set is seeded when storage is empty, an in-memory default set enforces during database outage, and a single-active-policy invariant is preserved by a partial unique index. Redaction is performed by descending-offset span splicing. This disclosure is published to establish dated public prior art and to bar patent claims over the disclosed mechanism.

---

## 1. Executive Summary

### 1.1 Thesis

Enterprises increasingly route natural-language text through third-party large-language-model (LLM) providers for chat, retrieval-augmented generation, voice transcription, and autonomous-agent reasoning. That text routinely contains regulated or secret material — social-security numbers, payment-card numbers, provider API keys, and trade-secret terms — which must not leave the trust boundary, or must leave only in redacted form, or must leave only toward an approved provider. The industry answer is a "guardrail gateway": a proxy that inspects outbound content and applies allow/redact/block policy. The gap this disclosure fills is that existing guardrail gateways scope policy by the **human** user and by the **API route**, but not by the identity of the **autonomous AI persona** that originated the request, and they treat the choice of downstream **provider** as an out-of-band routing concern rather than as a field of the same content decision.

The disclosed engine unifies these. In a platform where many autonomous AI personas — each with its own role, license tier, and blast radius — generate outbound traffic, the persona is a first-class policy subject. A finance-reconciliation persona may be forbidden from ever emitting an unredacted card number to any provider; a public-website copy persona may be permitted to emit contact PII to one specific provider but not another. The engine expresses both constraints as ordinary priority-ordered rows in one policy table, and its evaluation returns, in a single decision object, the action to take **and** the provider that is thereby authorized to receive the (possibly redacted) text.

### 1.2 Contributions

1. **Tri-axis policy scope.** A policy applies only when the request's route is in the policy's route set, the request's persona satisfies the policy's persona allow/deny list, and the request's user role satisfies the policy's role allow/deny list — three independent gates combined conjunctively.
2. **Persona-keyed DLP.** The AI persona identity is a native scoping axis, distinct from and additional to the human user, enabling per-autonomous-agent egress rules.
3. **Classification-conditional provider steering.** The first-match decision object carries both the action and the specific provider permitted to receive the text; a block decision degrades the provider to a sentinel "none", so provider authorization and content authorization are decided atomically.
4. **Fully fail-closed lifecycle.** Three independent fail-closed mechanisms — seed-on-empty, enforce-from-memory on storage outage, and a single-active-policy partial unique index — ensure the guard never silently degrades to allow-all.
5. **Descending-offset redaction splicing.** Detected spans are spliced right-to-left so that replacing one span with a different-length token never invalidates the recorded offsets of the remaining spans.
6. **Priority-ordered first-match evaluation** over database-backed policies with an in-memory read cache kept coherent with the durable store.

### 1.3 What is and is not claimed as the novel nub

The prior art for LLM guardrail gateways that route by policy is substantial and is acknowledged in Section 6 and in the companion `docs/PRIOR-ART.md`. The narrow, honest novelty of this disclosure is the **combination**: DLP rules keyed to the identity of the autonomous AI persona (not merely the human user or the route), **plus** per-policy provider steering emitted as a field of the same first-match content decision, **plus** the fully fail-closed policy lifecycle described in Section 3.5. Each ingredient exists somewhere; their conjunction in one decision object is the contribution this document places into the public domain.

---

## 2. Problem and the Inadequacy of Prior Art

### 2.1 The operational problem

Consider a platform hosting dozens of autonomous AI personas that call external LLM providers on behalf of the business: a customer-support persona, an engineering persona that reads source code, a finance persona that reconciles invoices, a marketing-copy persona. Each persona emits outbound text continuously. Three failure modes must be prevented:

- **Regulated-data exfiltration.** A persona pastes a customer's SSN or full card number into a provider prompt.
- **Secret exfiltration.** A persona, while debugging, includes a live API key or bearer token in a prompt.
- **Trade-secret leakage.** A persona forwards a document marked "confidential — internal only" to a provider whose data-retention terms are unacceptable.

The mitigation is an egress guard between the platform and every provider. But the guard's policy must be *conditioned on who is asking*. The finance persona's egress rules are stricter than the marketing persona's. Two different human users driving the *same* persona should be governed identically by persona; two different personas driven by the *same* user should be governed differently by persona. Route matters too: the same persona's traffic on a "voice" route (which is transcribed and low-latency) may warrant different handling from its "rag" route (which may embed retrieved documents).

### 2.2 Why user-scoped and route-scoped guardrails are insufficient

Commercial and open-source guardrail gateways (see Section 6) scope policy by:

- **API route / endpoint** — the URL or logical pipeline the request traverses; and
- **Human principal** — the authenticated user or API key, and their role or group.

Neither captures the **autonomous persona** as a subject. In a multi-persona platform the human "user" behind a request is frequently a service account or the platform itself; the meaningful accountable subject is the persona. A guard that cannot say "policy P applies when persona = `eng-fixer`, deny; when persona = `support-anna`, allow-redact" cannot express the required rules without proliferating brittle per-route or per-service-account proxies.

### 2.3 Why out-of-band provider routing is insufficient

Guardrail gateways typically make a content decision (allow/redact/block) and leave provider selection to a separate router (a load balancer, a model-tier resolver, a cost optimizer). This separation creates a **decision-coherence gap**: the content policy may assume the text is going to an approved provider while the router independently sends it elsewhere. By making the permitted provider a field of the *same* first-match decision, the disclosed engine closes that gap — the authorization to send *and* the destination that is thereby authorized are one atomic result. If content policy blocks, the provider field is a sentinel that no router can satisfy.

### 2.4 Why fail-open lifecycles are a latent breach

A DLP guard that stores its policies in an ephemeral location will, after a restart, come up with **zero** policies — and a naive first-match evaluator with an empty policy set returns "allow everything." The guard advertises enforcement while enforcing nothing. This is not hypothetical; it is the precise failure the reference implementation was built to eliminate. A correct DLP guard must be *fail-closed by construction*: an empty or unreachable policy store must yield *more* restriction, never less.

---

## 3. The Mechanism in Detail

### 3.1 Data flow overview

Every outbound text emission is intercepted and submitted to the engine as an **evaluation context** carrying: the human user (with role), the persona id, the route, and the input text. The engine returns a **decision object**. The caller obeys the decision: on `allow` it forwards the original text to `decision.provider`; on `redact` it forwards `decision.redactedText` to `decision.provider`; on `block` it emits nothing (the provider is the sentinel `none`).

```mermaid
flowchart LR
  A[AI persona / pipeline stage] -->|"context: user, personaId, route, inputText"| B[Egress Policy Engine]
  B --> C[Detectors run on inputText]
  C --> D{First matching policy<br/>by ascending priority}
  D -->|allow| E[Forward original text<br/>to decision.provider]
  D -->|redact| F[Forward redactedText<br/>to decision.provider]
  D -->|block| G[Emit nothing<br/>provider = none]
  D -->|no match / no policies| H[Fail-closed default set<br/>governs the decision]
  E --> P[(Third-party provider)]
  F --> P
```

### 3.2 The policy record and its three scoping axes

A policy is a document with the following shape (stored as one database row; nested `scope`/`conditions`/`actions`/`audit` held as JSON):

- `id`, `name`, `enabled`, `priority` (lower number evaluated first), `tags`.
- `scope.routes`: a set of pipeline routes the policy governs (e.g. `text-chat`, `voice`, `rag`, `broker`, `persona-brain`).
- `scope.personas`: `{ mode: 'allow' | 'deny', list: [personaId, …] }`.
- `scope.roles`: `{ mode: 'allow' | 'deny', list: [role, …] }`.
- `conditions.classifications`: the set of detector classification types this policy reacts to (e.g. `ssn`, `credit-card`, `api-key`, `email`, `phone`, `trade-secret`).
- `actions.default`: `allow | redact | block`.
- `actions.provider`: the provider permitted to receive the text when the action is not block.
- `actions.redactPattern`: the replacement token used for redaction.
- `audit`: whether decisions are logged, and (always false for content) whether raw text is included.

The **applicability predicate** is conjunctive over the three axes:

```mermaid
flowchart TD
  S[Candidate policy] --> E{enabled?}
  E -- no --> X[Does not apply]
  E -- yes --> R{route in scope.routes?<br/>empty set = all routes}
  R -- no --> X
  R -- yes --> P{persona satisfies<br/>scope.personas allow/deny?}
  P -- no --> X
  P -- yes --> U{user role satisfies<br/>scope.roles allow/deny?}
  U -- no --> X
  U -- yes --> A[Policy applies]
```

Allow-mode semantics: if the list is non-empty and the subject is **not** in it, the policy does not apply. Deny-mode semantics: if the subject **is** in the list, the policy does not apply. An empty list means the axis does not constrain applicability. This lets one policy target exactly one persona (`personas: {mode:'allow', list:['finance-recon']}`), exclude one persona (`{mode:'deny', list:['public-copy']}`), or ignore persona entirely (`{mode:'allow', list:[]}`).

### 3.3 Detectors

The engine runs a fixed battery of content detectors over the input text, each yielding zero or more matches. A match carries `{ type, confidence, evidence, position, length, maskedValue }`. The empirically-tuned confidence weights are **[WITHHELD — trade secret]**; the *detection logic* is disclosed fully:

- **SSN** — matches `NNN-NN-NNNN` (separators optional) and applies allocation-validity filtering: area block is rejected when it equals `000`, equals `666`, or is `≥ 900`; the group is rejected when `00`; the serial is rejected when `0000`. This suppresses obvious non-SSN digit runs.
- **Credit card** — matches 13–19-digit groupings across common brand layouts, strips separators, and confirms with the **Luhn** checksum before flagging. Luhn (mod-10) rejects the large majority of random digit runs, sharply cutting false positives.
- **API key / token** — signature patterns for provider secrets: `sk-`/`sk-proj-` (OpenAI-style), `gh[ospru]_…` (GitHub-style), `[sp]k_(live|test)_…` (Stripe-style), `AKIA…` (AWS-style), generic `api_key=…`/`secret_key=…` assignments, and `Bearer …` tokens. Any signature match is classified `api-key`.
- **Email** — RFC-shaped local@domain.
- **Phone** — separator-bearing NANP and international `+CC` numbers; requiring separators prevents firing on bare digit runs already covered by the higher-severity secret detectors.
- **Trade secret** — a configurable keyword list (default: `proprietary, confidential, internal only, do not share, trade secret`); any occurrence flags `trade-secret`.

Detectors are pure and order-independent; results are unioned and sorted by position.

```mermaid
flowchart LR
  T[inputText] --> D1[SSN + allocation validity]
  T --> D2[Card + Luhn checksum]
  T --> D3[API-key / token signatures]
  T --> D4[Email]
  T --> D5[Phone with separators]
  T --> D6[Trade-secret keywords]
  D1 & D2 & D3 & D4 & D5 & D6 --> M[Union of spans<br/>type, position, length, confidence]
  M --> S[Sort by position ascending]
```

### 3.4 First-match evaluation and provider steering

Given the context, the engine:

1. Filters to `enabled` policies and sorts them by `priority` ascending.
2. If there are **no enabled policies**, the fail-closed lifecycle (Section 3.5) has already guaranteed a default enforcing set exists; in the degenerate empty case the caller sees an explicit "no policies" reason.
3. Runs all detectors once over the input text.
4. Iterates policies in priority order. For each policy that **applies** (Section 3.2) *and* for which at least one detected classification is in `conditions.classifications`, it constructs the decision and **returns immediately** — first match wins.
5. If no policy both applies and matches a classification, returns an explicit "no match" allow with reasons (subject to the fail-closed default set governing what policies exist).

The decision object is:

```
{
  allowed:      action === 'allow',
  action:       'allow' | 'redact' | 'block',
  provider:     action === 'block' ? 'none' : policy.actions.provider,
  redactedText: <present only when action === 'redact'>,
  reasons:      [ { code, label, detail }, … ],
  classifications: [ { type, confidence, evidence }, … ],
  policyId, policyName, policyPriority,
  matchedPolicies: [ policyId ]
}
```

The **provider steering** is the `provider` field: a block sets it to the sentinel `none` (no router can satisfy it), while allow/redact carry the matched policy's declared provider. Thus the same first-match decision authorizes *both* the content *and* its destination.

```mermaid
sequenceDiagram
  participant C as Caller (persona pipeline)
  participant E as Policy Engine
  participant DB as Policy store (cache over DB)
  participant L as Audit log
  C->>E: evaluate({user, personaId, route, inputText})
  E->>DB: enabled policies, sorted by priority asc
  E->>E: detectAll(inputText)
  loop each policy in priority order
    E->>E: policyApplies(route, persona, role)?
    E->>E: any detected type in conditions.classifications?
    alt applies AND matches
      E->>E: build decision (action + provider)
      opt action != allow
        E->>L: append audit (no raw text)
      end
      E-->>C: decision (first match)
    end
  end
  E-->>C: no-match allow
```

### 3.5 The fail-closed lifecycle

Three mechanisms make the engine fail-closed at every stage of its lifecycle:

**(a) Seed-on-empty.** At load, the engine reads all policies from the durable store into an in-memory cache. If the store is **empty**, it seeds a default enforcing policy set — a high-priority policy that *blocks* the high-severity secret classes (SSN, card, API key) and a lower-priority policy that *redacts* contact PII (email, phone) — then activates the block policy. An empty store therefore yields enforcement, never allow-all. Seeding is itself configurable (it can be disabled) but defaults to on.

**(b) Enforce-from-memory on storage outage.** If the durable store is **unreachable** at load (e.g. very early boot, or a database outage), the load path catches the error and populates the in-memory cache from the same default enforcing set, logging that it is operating without persistence. Persistence resumes on the next successful load. The guard never runs with an empty policy set merely because the database is down.

**(c) Single-active-policy invariant.** At most one policy is "active" at a time. This is enforced structurally by a **partial unique index** on the store: `UNIQUE (is_active) WHERE is_active`. Activation clears the current active flag and sets the new one **inside one transaction**, so the invariant is never violated even under concurrent activation attempts — a second concurrent activator either serializes behind the first or fails the unique constraint rather than producing two active policies.

```mermaid
stateDiagram-v2
  [*] --> Loading
  Loading --> Reading: store reachable
  Loading --> MemoryDefaults: store unreachable (outage)
  Reading --> Seeding: store empty
  Reading --> Ready: policies present
  Seeding --> Ready: default enforcing set written + activated
  MemoryDefaults --> Ready: default enforcing set in memory (no persistence)
  Ready --> Reading: reload / next boot
  note right of MemoryDefaults
    Fail-closed: never allow-all
    on empty or unreachable store
  end note
```

### 3.6 Descending-offset redaction splicing

When the action is `redact`, the engine replaces each matched span with the policy's redaction token. The subtlety: replacing a span of length *L* with a token of length *L′ ≠ L* shifts every character after it, which would invalidate the recorded `position` of all later matches if applied left-to-right. The engine therefore sorts the matched spans by `position` **descending** and splices right-to-left: `text = text[0:pos] + token + text[pos+len:]`. Because each splice only affects characters at or after `pos`, and later (higher-position) spans are processed first, every remaining span's recorded offset is still valid when its turn comes. This is O(n) in the number of spans with no offset bookkeeping.

```
text:   "SSN 123-45-6789 card 4111 1111 1111 1111"
spans:  [ssn @4 len11], [card @21 len19]
splice order (desc): card first, then ssn
result: "SSN ***REDACTED*** card ***REDACTED***"
```

### 3.7 Cache coherence and auditing

The database is the source of truth; an in-memory cache serves fast synchronous reads for evaluation. Every mutation (upsert, activate, delete) writes to the database **first**, then updates the cache, so a crash between the two leaves the durable store correct and the cache is rebuilt on next load. Non-allow decisions are appended to an append-only audit log with actor, role, route, action, and structured detail — but **never the raw text** (the audit's `includeText` is fixed false), so the DLP log does not itself become a data-exfiltration vector.

---

## 4. Data Model

Two tables in a dedicated `security` schema.

**`egress_policies`** — one row per policy:

| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | stable policy id |
| `name` | TEXT | human label |
| `enabled` | BOOLEAN | evaluation gate |
| `priority` | INTEGER | ascending = first |
| `tags` | JSON | free-form labels |
| `scope` | JSON | `{ routes, personas{mode,list}, roles{mode,list} }` |
| `conditions` | JSON | `{ classifications: [...] }` |
| `actions` | JSON | `{ default, provider, redactPattern }` |
| `audit` | JSON | `{ logDecisions, includeText:false }` |
| `is_active` | BOOLEAN | at most one true |
| `created_at` / `updated_at` | TIMESTAMPTZ | lifecycle |

Indexes: on `priority`, on `enabled`, and the **partial unique index** `UNIQUE (is_active) WHERE is_active` enforcing the single-active invariant.

The nested policy shape is stored as JSON because it is read and written as a whole document by the engine and never queried field-by-field — the right fit for a document that the application, not the database, interprets.

**`egress_audit_log`** — append-only decision audit:

| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | uuid |
| `at` | TIMESTAMPTZ | decision time |
| `level` / `category` | TEXT | `warn` / `egress` |
| `actor` / `actor_role` | TEXT | who |
| `ip` / `route` | TEXT | where |
| `action` / `target` / `message` | TEXT | what |
| `details` | JSON | classifications, policy id/name — **no raw text** |

Indexes on `at DESC`, `actor`, `action`.

A full clean-room schema is provided as `src/schema.sql`.

---

## 5. Worked Example

Two personas share one human service account. The active policy set (priority ascending):

1. **P10 `finance-block-secrets`** — `scope.routes=[text-chat, rag]`, `scope.personas={allow, [finance-recon]}`, `conditions.classifications=[ssn, credit-card, api-key]`, `actions={block, provider=none}`.
2. **P20 `support-redact-pii`** — `scope.personas={allow, [support-anna]}`, `conditions.classifications=[email, phone, ssn, credit-card]`, `actions={redact, provider=approved-eu}`.
3. **P30 `default-redact`** — `scope` empty (all), `conditions.classifications=[email, phone]`, `actions={redact, provider=approved-us}`.

**Request A** — persona `finance-recon`, route `rag`, text `"reconcile card 4111 1111 1111 1111 for acct"`.
Detectors flag a Luhn-valid `credit-card`. P10 applies (route ∈ set, persona ∈ allow-list) and reacts to `credit-card` → **first match** → `block`, provider `none`. Nothing is emitted. Audited.

**Request B** — persona `support-anna`, route `text-chat`, text `"email me at a@b.com or 555-123-4567"`.
P10 does not apply (persona not `finance-recon`). P20 applies and reacts to `email` and `phone` → `redact`, provider `approved-eu`, `redactedText = "email me at ***REDACTED*** or ***REDACTED***"`. Emitted to `approved-eu`.

**Request C** — persona `marketing-copy`, route `text-chat`, text `"our proprietary launch date is soon"`.
No policy lists `trade-secret` in `conditions.classifications`, so although the detector flags it, no policy *reacts* to it → no match → allow with reason `no-match`, default provider. (Adding a `trade-secret`-reacting policy would change this — the example shows that detection and policy reaction are decoupled.)

**Request D** — same as B but the database is unreachable at boot. The engine loaded the **in-memory default enforcing set**: block SSN/card/API-key at P10, redact email/phone at P20. B's email and phone are redacted to the default provider. The guard enforced despite the outage.

---

## 6. Prior-Art Delta

| Capability | Typical LLM guardrail gateway | Cloud DLP / CASB | **This disclosure** |
|---|---|---|---|
| Content detectors (PII, secrets) | Yes | Yes | Yes (SSN validity, Luhn, key signatures, keywords) |
| Route / endpoint scoping | Yes | Partial | Yes |
| Human user / role scoping | Yes | Yes | Yes |
| **Autonomous AI-persona scoping** | No | No | **Yes (native allow/deny axis)** |
| **Provider steering in the content decision** | No (out-of-band router) | No | **Yes (provider is a field of the first-match decision)** |
| First-match priority ordering | Common | Varies | Yes |
| **Seed-on-empty fail-closed default** | Rare | N/A | **Yes** |
| **Enforce-from-memory on storage outage** | Rare | N/A | **Yes** |
| **Single-active-policy partial unique index** | No | No | **Yes** |
| Descending-offset redaction splicing | Implementation detail | N/A | **Disclosed explicitly** |
| Audit without raw text | Varies | Yes | Yes (fixed `includeText=false`) |

The delta that is genuinely narrow is the **middle two rows plus the three fail-closed rows in combination**: persona-keyed policy, provider steering fused into the content decision, and a lifecycle that is fail-closed on empty, on outage, and on the active-policy invariant. See `docs/PRIOR-ART.md` for cited references and an honest statement of the novelty nub.

---

## 7. Claims (Prose)

The following are stated in patent-style prose to delimit the disclosed subject matter now placed in the public domain. They are disclosure claims, not granted patent claims.

**Independent claim I1.** A method for governing egress of text from an automated system to an external service provider, comprising: storing a plurality of policy records each having a priority, an applicability scope, a set of content-classification conditions, and an action specifying one of allow, redact, or block together with an identifier of a provider permitted to receive the text; receiving an evaluation context comprising a pipeline route, an identifier of an autonomous artificial-intelligence persona, and a human user role; running content detectors over the text to produce classified spans; selecting, in ascending priority order, a first policy record whose applicability scope is satisfied by the route, the persona identifier, and the user role and whose classification conditions include at least one detected classification; and returning a single decision object comprising the selected policy's action and the provider identifier permitted to receive the text under that action, wherein a block action sets the provider identifier to a sentinel value denoting no permitted provider.

**Dependent claims.**

1. The method of I1 wherein the applicability scope comprises a persona list and a mode selected from allow and deny, and the scope is satisfied for the persona axis when the mode is allow and the persona identifier is in the list, or the mode is deny and the persona identifier is not in the list, or the list is empty.
2. The method of I1 wherein the applicability scope independently and conjunctively constrains a route set, a persona allow/deny list, and a user-role allow/deny list.
3. The method of I1 wherein, when the policy store is empty at load time, a default enforcing policy set is seeded that blocks a first group of high-severity classifications and redacts a second group of contact classifications, such that an empty store yields enforcement rather than unrestricted egress.
4. The method of I1 wherein, when the policy store is unreachable at load time, evaluation proceeds against an in-memory default enforcing policy set, such that a storage outage does not yield unrestricted egress.
5. The method of I1 wherein exactly one policy record is marked active at a time, the invariant being enforced by a partial unique database index conditioned on the active flag, and activation clears the prior active record and sets the new active record within a single transaction.
6. The method of I1 wherein redaction replaces each detected span with a replacement token by processing detected spans in descending order of their start offset, whereby replacement of a span with a token of different length does not invalidate the recorded offsets of remaining spans.
7. The method of I1 wherein a content detector for payment-card numbers confirms candidate digit sequences with a Luhn modulo-ten checksum before classification.
8. The method of I1 wherein a content detector for social-security numbers rejects candidates whose area block equals zero, equals a reserved value, or is at or above a reserved threshold, or whose group or serial fields are all zeros.
9. The method of I1 wherein a content detector for secrets matches provider-specific key and token signatures and a generic bearer-token signature.
10. The method of I1 wherein a content detector for trade secrets matches a configurable keyword list.
11. The method of I1 wherein the decision object is appended to an append-only audit log that records actor, role, route, action, and matched policy identity but excludes the raw text.
12. The method of I1 wherein the policy records are held in an in-memory read cache over a durable store, every mutation is written to the durable store before the cache is updated, and the cache is rebuilt from the durable store at load.
13. The method of I1 wherein the empirically-tuned per-detector confidence weights and detection thresholds are configuration-supplied and not hard-coded.
14. The method of I1 wherein the route is one of a text-chat route, a voice route, a retrieval-augmented-generation route, a broker route, and a persona-brain route.
15. The method of I1 wherein detection over the text is decoupled from policy reaction, such that a classification may be detected yet produce no match when no applicable policy lists that classification among its conditions.
16. A system comprising one or more processors and storage configured to perform the method of any of the foregoing.
17. A non-transitory computer-readable medium storing instructions that, when executed, perform the method of any of the foregoing.

---

## Appendix A — Reference Implementation

A clean-room, dependency-free, offline-runnable Node.js (ESM) reference implementation accompanies this disclosure under `src/` (`core.js`, `engine.js`, `memstore.js`, `example.js`, `schema.sql`). It contains no proprietary code, no real provider integrations, and no credentials; all provider calls are represented by injectable stubs and all empirically-tuned constants are illustrative placeholders. Running `node src/example.js` demonstrates seed-on-empty, persona/route/role scoping, provider steering, block vs. redact, descending-offset redaction, and enforce-from-memory on simulated storage outage.

## Appendix B — Configuration Surface

The following are configuration-supplied (never hard-coded): whether the guard is enabled; whether default seeding is enabled; the trade-secret keyword list; per-detector confidence weights and thresholds **[WITHHELD — trade secret]**; the default provider identifier; and the redaction token. This mirrors the platform rule that every behavior-controlling value is externally configurable.

## Appendix C — Threat Model Notes

The engine defends against accidental and semi-adversarial egress of regulated/secret content by cooperating pipeline stages. It is not a defense against a fully adversarial persona that deliberately encodes secrets to evade signature detectors; such evasion is out of scope and is addressed by orthogonal controls (provider contracts, output-side scanning, tokenization). The fail-closed lifecycle specifically defends against the *operational* failure mode in which a restart or outage silently disables enforcement.

## Appendix D — Provenance

This disclosure generalizes a production mechanism deployed within an OS-kernel-style LLM platform (module identifier P2 "egress-guard"), migrated from an ephemeral file store to a durable relational store precisely to eliminate the post-restart fail-open described in Section 2.4. The disclosure is clean-room re-expressed and carries no production identifiers, endpoints, or secrets.

---

*Published 2026-07-03 by Gus IT LLC (Florida, USA), author Gustavo Assuncao, PhD. Licensed AGPL-3.0-or-later; commercial licensing available via gus@gusit.de. This document is intended as enabling public prior art.*