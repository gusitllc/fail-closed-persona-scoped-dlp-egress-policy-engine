# Figures

Companion diagrams for the defensive publication. Each is self-contained Mermaid; captions state what the figure establishes as prior art.

## Figure 1 — End-to-end egress decision path

The persona pipeline submits a context; the engine detects, evaluates in priority order, and the caller obeys a decision that names both the action and the permitted provider.

```mermaid
flowchart LR
  A[AI persona / pipeline stage] -->|context| B[Egress Policy Engine]
  B --> C[Detectors]
  C --> D{First matching policy<br/>ascending priority}
  D -->|allow| E[original text to provider]
  D -->|redact| F[redactedText to provider]
  D -->|block| G[emit nothing, provider=none]
  E --> P[(Third-party provider)]
  F --> P
```

Caption: Establishes that the content action and the provider authorization are produced by one first-match evaluation, not two independent stages.

## Figure 2 — Conjunctive tri-axis applicability

A policy applies only when route, persona, and role gates all pass. Persona is a first-class axis alongside route and human role.

```mermaid
flowchart TD
  S[Candidate policy] --> E{enabled?}
  E -- no --> X[Skip]
  E -- yes --> R{route in scope.routes?}
  R -- no --> X
  R -- yes --> P{persona ok?<br/>allow/deny list}
  P -- no --> X
  P -- yes --> U{user role ok?<br/>allow/deny list}
  U -- no --> X
  U -- yes --> A[Applies]
```

Caption: Establishes persona-keyed DLP scoping as a native, independent applicability axis.

## Figure 3 — Fail-closed lifecycle states

Empty store seeds an enforcing set; unreachable store enforces from memory; a partial unique index keeps exactly one active policy.

```mermaid
stateDiagram-v2
  [*] --> Loading
  Loading --> Reading: store reachable
  Loading --> MemoryDefaults: store unreachable
  Reading --> Seeding: store empty
  Reading --> Ready: policies present
  Seeding --> Ready
  MemoryDefaults --> Ready
  Ready --> Reading: reload
```

Caption: Establishes three independent fail-closed mechanisms across the policy lifecycle.

## Figure 4 — Descending-offset redaction

Spans are spliced right-to-left so that variable-length replacement never invalidates remaining offsets.

```mermaid
flowchart LR
  M[matched spans with position,length] --> S[sort by position DESC]
  S --> L1[splice highest-offset span first]
  L1 --> L2[splice next lower offset]
  L2 --> Ln[... down to lowest offset]
  Ln --> R[redacted text, all offsets stayed valid]
```

Caption: Establishes the right-to-left splice technique as the redaction method.

## Figure 5 — Cache-over-store coherence

The durable store is source of truth; the in-memory cache serves evaluation reads; mutations write the store first.

```mermaid
sequenceDiagram
  participant API as Mutation API
  participant DB as Durable store
  participant C as In-memory cache
  participant EV as Evaluation
  API->>DB: write policy (source of truth)
  DB-->>API: ok
  API->>C: update cache
  EV->>C: read policies (sync, fast)
  Note over DB,C: crash between writes -> store correct, cache rebuilt on load
```

Caption: Establishes write-store-first coherence so a crash never leaves the durable policy set wrong.