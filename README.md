# Fail-Closed, Persona-Scoped DLP Egress Policy Engine — Defensive Publication

> **Public prior art.** This repository publishes an enabling, dated technical disclosure of a data-loss-prevention (DLP) egress policy engine for LLM traffic, together with a clean-room reference implementation. Its purpose is to establish public prior art and bar others from patenting the disclosed mechanism.

**License:** AGPL-3.0-or-later **+** commercial. Dual-licensed by **Gus IT LLC** (Florida, USA). For a commercial license (proprietary/closed use without AGPL obligations), contact **gus@gusit.de**.

**Author:** Gustavo Assuncao, PhD · **Publisher:** Gus IT LLC · **Date:** 2026-07-03 · **Version:** 1.0

---

## What this is

A defensive publication describing an **egress DLP policy engine** that decides what outbound text an autonomous AI system may send to third-party model providers. Its distinguishing traits:

- **Persona-scoped policy.** Rules are keyed not only to the API route and the human user role, but to the identity of the **autonomous AI persona** that originated the request — a native allow/deny scoping axis.
- **Classification-conditional provider steering.** A single first-match decision returns both the content **action** (allow / redact / block) *and* the **provider** permitted to receive the resulting text. A block degrades the provider to a sentinel `none`, so content authorization and destination authorization are decided atomically.
- **Fully fail-closed lifecycle.** The guard seeds an enforcing default policy set when storage is empty, enforces from an in-memory default set during a database outage, and preserves a single-active-policy invariant via a partial unique index. It never silently degrades to allow-all.
- **Descending-offset redaction splicing.** Detected spans are replaced right-to-left so variable-length redaction never invalidates remaining offsets.
- **Real detectors.** SSN with allocation-validity filtering, Luhn-validated payment cards, provider key/token signatures, emails, separator-bearing phone numbers, and configurable trade-secret keywords.

## Why publish instead of patent

LLM guardrail gateways that route by policy are well-established prior art. The narrow, honest novelty here is the **combination** — persona-keyed DLP + provider steering fused into the content decision + an end-to-end fail-closed lifecycle. Publishing an enabling, dated disclosure places that combination in the public domain so no one can fence it off with a method patent, while keeping it free for all to implement. See [`docs/PRIOR-ART.md`](docs/PRIOR-ART.md) for cited references and the honest novelty nub.

## Repository layout

| Path | Contents |
|---|---|
| [`DEFENSIVE-PUBLICATION.md`](DEFENSIVE-PUBLICATION.md) | The full ~5,000-word disclosure: mechanism, data model, worked example, prior-art delta, and prose claims. |
| [`docs/FIGURES.md`](docs/FIGURES.md) | Mermaid figures with captions. |
| [`docs/PRIOR-ART.md`](docs/PRIOR-ART.md) | Real references, delta table, novelty analysis. |
| [`docs/OPEN-SOURCE-APP.md`](docs/OPEN-SOURCE-APP.md) | How the reference maps to a self-hostable service + a Kubernetes/AKS deployment sketch. |
| [`src/`](src/) | Clean-room, dependency-free, offline-runnable Node.js (ESM) reference implementation. |
| [`src/README.md`](src/README.md) | Clean-room notice + files table. |

## Run the reference

No dependencies, no network, no credentials. Requires only a recent Node.js with ESM support.

```bash
node src/example.js
```

This demonstrates, end to end: seed-on-empty enforcement, tri-axis (route + persona + role) scoping, provider steering, block vs. redact, descending-offset redaction, and enforce-from-memory during a simulated storage outage. All provider integrations are injectable stubs; all empirically-tuned constants are illustrative placeholders (production values are withheld as trade secrets).

## Scope and non-goals

This is a **defensive publication and reference**, not a production security product. The engine defends against accidental and semi-adversarial egress by cooperating pipeline stages; it is not a defense against a fully adversarial persona that deliberately encodes secrets to evade signature detectors (that is addressed by orthogonal controls — provider contracts, output-side scanning, tokenization). The fail-closed lifecycle specifically defends the *operational* failure mode where a restart or outage silently disables enforcement.

## Prior-art citation

If you are assessing patentability of a persona-scoped and/or provider-steering egress-DLP mechanism, cite this document by title, author (Gustavo Assuncao, PhD), publisher (Gus IT LLC), and publication date (2026-07-03). It is intended as enabling prior art as of that date.

## License summary

- **Code and text:** GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later). Network use triggers AGPL source-availability obligations.
- **Commercial license:** available from Gus IT LLC for use without AGPL obligations. Contact **gus@gusit.de**.

The disclosure itself is published as public prior art; nothing in the license is intended to restrict citing or relying on the *disclosure* to defeat later patent claims.

---

*Published by Gus IT LLC (Florida, USA), 2026-07-03. Author: Gustavo Assuncao, PhD.*