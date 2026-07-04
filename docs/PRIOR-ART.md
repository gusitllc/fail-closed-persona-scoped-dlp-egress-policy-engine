
# Prior Art and Novelty Analysis

This document situates the disclosed mechanism against real, publicly documented prior art and states, honestly, the narrow nub that is new. The overall prior-art density for "LLM egress guardrails that route by policy" is **moderate** — the category is well populated, so the contribution is a specific combination, not the category.

## Real reference points

1. **DLP / CASB systems (broadly).** Enterprise data-loss-prevention and cloud-access-security-broker products have, for years, inspected outbound content for regulated data (SSNs, PAN/card numbers via Luhn, secrets) and applied allow/redact/block actions scoped to users, groups, and destinations. These establish content detection and user/destination-scoped action as old art.
2. **Presidio-class PII detection (open source).** Named-entity + pattern + checksum PII detection with configurable recognizers and redaction/anonymization is public prior art for the *detector* layer, including Luhn-validated card detection and confidence-weighted matches.
3. **LLM guardrail gateways / AI gateways.** A now-common architectural pattern places a policy-enforcing proxy between applications and LLM providers, applying input/output filters, PII redaction, and allow/deny policy, often keyed to API key, route, or team. These establish route- and user-scoped, first-match-style policy enforcement in front of model providers.
4. **Model routers / gateways with provider selection.** Multi-provider routing layers select a downstream provider by cost, latency, capability, or tenant. These establish provider selection — but as a **separate** concern from the content/DLP decision.
5. **Partial unique indexes for "single active row."** Using a partial unique index conditioned on a boolean flag to enforce "at most one active" is a known relational-database idiom. It is prior art as a technique; its application here is to the DLP active-policy invariant.
6. **Luhn checksum and SSN allocation rules.** Both are long-standing public algorithms/specifications; their use as detector gates is not novel in isolation.

## Delta table

| Element | Closest prior art | Novel here? |
|---|---|---|
| PII/secret detectors with Luhn + SSN validity | Presidio-class, DLP/CASB | No |
| Allow/redact/block first-match policy at an LLM proxy | AI gateways | No |
| Route and human-user/role scoping | AI gateways, CASB | No |
| **Autonomous AI-persona as a native scoping axis** | — | **Yes** |
| **Provider steering as a field of the same content decision** | model routers (separate), gateways | **Yes (fusion)** |
| **Seed-on-empty + enforce-from-memory-on-outage together** | — | **Yes (as a lifecycle)** |
| Single-active partial unique index | DB idiom | Applied, not novel per se |
| Descending-offset redaction splice | implementation folklore | Disclosed explicitly |

## The honest novelty nub

Strip away everything old and three things remain, and they matter only **together**:

- **Persona-keyed DLP.** Existing gateways can say "user Alice" or "route /rag"; they do not treat the *autonomous AI persona* as the accountable policy subject with its own allow/deny axis. In a platform of many autonomous personas, the persona — not the frequently-synthetic human user behind the call — is the meaningful subject. Making persona a first-class, independent scoping axis is the first new element.
- **Provider steering fused into the content decision.** Prior art decides *content* (allow/redact/block) in the guardrail and decides *provider* in a separate router. Fusing them so the first-match decision object carries the permitted provider — and degrades it to a sentinel `none` on block — closes the decision-coherence gap between "may this text leave" and "where may it go." That fusion, per policy, is the second new element.
- **A lifecycle that is fail-closed on all three of: empty store, unreachable store, and the active-policy invariant.** Individually each guard exists somewhere; combined into one engine so that no restart, no outage, and no concurrent activation can silently produce allow-all is the third element.

## Why publish rather than patent

The category is crowded enough that broad claims would be unpatentable, while the narrow combination is exactly the kind of thing a competitor might attempt to fence off with a method claim. Publishing an enabling, dated, public disclosure of the combination places it in the public domain and bars such claims, while the dual license (AGPL-3.0-or-later + commercial) governs reuse of the accompanying reference code. The intent is defensive: keep the persona-scoped, provider-steering, fail-closed egress-DLP pattern free for all to implement.
