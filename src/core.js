// core.js — Fail-closed, persona-scoped DLP egress policy engine (reference core)
// Clean-room, dependency-free, offline. No proprietary code, no credentials.
// Pure functions only: detectors, tri-axis applicability, first-match evaluation,
// and descending-offset redaction. See ../DEFENSIVE-PUBLICATION.md.
//
// Empirically-tuned confidence weights below are ILLUSTRATIVE placeholders;
// production-tuned values are withheld as trade secrets.

'use strict';

// ---------------------------------------------------------------------------
// Detectors. Each returns an array of spans:
//   { type, confidence, evidence, position, length, maskedValue }
// Confidence values are illustrative (WITHHELD in production).
// ---------------------------------------------------------------------------

export function detectSSN(text) {
  const re = /\b(\d{3})-?(\d{2})-?(\d{4})\b/g;
  const out = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    const [full, area, group, serial] = m;
    const a = Number.parseInt(area, 10);
    // Allocation-validity filtering: reject reserved/invalid area, group, serial.
    if (a === 0 || a === 666 || a >= 900) continue;
    if (group === '00' || serial === '0000') continue;
    out.push({ type: 'ssn', confidence: 0.9 /* illustrative */, evidence: `SSN pattern at ${m.index}`, position: m.index, length: full.length, maskedValue: `***-**-${serial.slice(-2)}` });
  }
  return out;
}

export function luhnValid(digits) {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0, even = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number.parseInt(digits[i], 10);
    if (even) { d *= 2; if (d > 9) d -= 9; }
    sum += d; even = !even;
  }
  return sum % 10 === 0;
}

export function detectCreditCard(text) {
  const patterns = [
    /\b(\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4})\b/g,
    /\b(\d{4}[\s-]?\d{6}[\s-]?\d{5})\b/g,
    /\b(\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{3})\b/g,
  ];
  const out = [], seen = new Set();
  for (const re of patterns) {
    let m;
    while ((m = re.exec(text)) !== null) {
      const digits = m[1].replace(/[\s-]/g, '');
      if (seen.has(digits) || digits.length < 13 || digits.length > 19) continue;
      if (!luhnValid(digits)) continue; // Luhn gate cuts false positives
      seen.add(digits);
      out.push({ type: 'credit-card', confidence: 0.95 /* illustrative */, evidence: `Card pattern at ${m.index}`, position: m.index, length: m[0].length, maskedValue: `****-****-****-${digits.slice(-4)}` });
    }
  }
  return out;
}

export function detectEmail(text) {
  const re = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
  const out = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    const email = m[0];
    const [local, domain] = email.split('@');
    out.push({ type: 'email', confidence: 0.85 /* illustrative */, evidence: `Email at ${m.index}`, position: m.index, length: email.length, maskedValue: `${local[0]}***@${domain}` });
  }
  return out;
}

export function detectPhone(text) {
  // Separator-bearing only, so bare digit runs (SSN/card/IDs) don't fire here.
  const patterns = [
    /\b(?:\+?1[-.\s])?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/g,
    /\+\d{1,3}[-.\s]\d{1,4}[-.\s]\d{2,4}[-.\s]?\d{2,4}\b/g,
  ];
  const out = [], seen = new Set();
  for (const re of patterns) {
    let m;
    while ((m = re.exec(text)) !== null) {
      const value = m[0];
      const digits = value.replace(/\D/g, '');
      if (digits.length < 7 || digits.length > 15 || seen.has(m.index)) continue;
      seen.add(m.index);
      out.push({ type: 'phone', confidence: 0.7 /* illustrative */, evidence: `Phone at ${m.index}`, position: m.index, length: value.length, maskedValue: `***-***-${digits.slice(-4)}` });
    }
  }
  return out;
}

export function detectAPIKey(text) {
  // Signature patterns match the SHAPE of provider secrets to redact them.
  // No real secret values appear here.
  const sigs = [
    { re: /\b(sk-(?:proj-)?[A-Za-z0-9]{20,})\b/g, sub: 'openai-style-key' },
    { re: /\b(gh[ospru]_[A-Za-z0-9]{32,})\b/g, sub: 'github-style-token' },
    { re: /\b([sp]k_(?:live|test)_[A-Za-z0-9]{24,})\b/g, sub: 'stripe-style-key' },
    { re: /\b(AKIA[0-9A-Z]{16})\b/g, sub: 'aws-style-access-key' },
    { re: /\b(?:api[_-]?key|apikey|access[_-]?token|secret[_-]?key)[\s:=]+([A-Za-z0-9_\-]{20,})/gi, sub: 'generic-key-assignment' },
    { re: /\b(Bearer\s+[A-Za-z0-9_\-.]{20,})/g, sub: 'bearer-token' },
  ];
  const out = [];
  for (const { re, sub } of sigs) {
    const r = new RegExp(re);
    let m;
    while ((m = r.exec(text)) !== null) {
      out.push({ type: 'api-key', subtype: sub, confidence: 0.9 /* illustrative */, evidence: `${sub} at ${m.index}`, position: m.index, length: m[0].length, maskedValue: '***API-KEY***' });
    }
  }
  return out;
}

export function detectTradeSecret(text, keywords) {
  const kws = (keywords && keywords.length) ? keywords : ['proprietary', 'confidential', 'internal only', 'do not share', 'trade secret'];
  const lower = text.toLowerCase();
  const out = [];
  for (const kw of kws) {
    const idx = lower.indexOf(kw);
    if (idx >= 0) out.push({ type: 'trade-secret', confidence: 0.6 /* illustrative */, evidence: `Keyword "${kw}" at ${idx}`, position: idx, length: kw.length, maskedValue: '***TRADE-SECRET***' });
  }
  return out;
}

export function detectAll(text, opts = {}) {
  if (!text || typeof text !== 'string') return [];
  return [
    ...detectSSN(text),
    ...detectCreditCard(text),
    ...detectEmail(text),
    ...detectPhone(text),
    ...detectAPIKey(text),
    ...detectTradeSecret(text, opts.tradeSecretKeywords),
  ].sort((a, b) => a.position - b.position);
}

// ---------------------------------------------------------------------------
// Tri-axis applicability: route AND persona AND role, conjunctive.
// ---------------------------------------------------------------------------

export function policyApplies(policy, context) {
  const { user, personaId, route } = context;
  if (!policy.enabled) return false;

  const scope = policy.scope || {};
  const routes = Array.isArray(scope.routes) ? scope.routes : [];
  if (routes.length > 0 && !routes.includes(route)) return false;

  const personas = scope.personas || { mode: 'allow', list: [] };
  if (Array.isArray(personas.list) && personas.list.length > 0) {
    const inList = personas.list.includes(personaId);
    if (personas.mode === 'allow' && !inList) return false;
    if (personas.mode === 'deny' && inList) return false;
  }

  const roles = scope.roles || { mode: 'allow', list: [] };
  const role = user && user.role;
  if (Array.isArray(roles.list) && roles.list.length > 0 && role) {
    const inList = roles.list.includes(role);
    if (roles.mode === 'allow' && !inList) return false;
    if (roles.mode === 'deny' && inList) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Descending-offset redaction: splice right-to-left so variable-length
// replacement never invalidates the remaining recorded offsets.
// ---------------------------------------------------------------------------

export function redactSpans(text, spans, token) {
  if (!spans.length) return text;
  const desc = [...spans].sort((a, b) => b.position - a.position);
  let out = text;
  for (const s of desc) {
    out = out.substring(0, s.position) + token + out.substring(s.position + s.length);
  }
  return out;
}

// ---------------------------------------------------------------------------
// First-match evaluation. Returns a single decision object carrying BOTH the
// action AND the provider permitted to receive the text (block => 'none').
// `policies` must already be the enabled set; caller sorts by priority asc.
// ---------------------------------------------------------------------------

export function evaluate(policies, context, opts = {}) {
  const defaultProvider = opts.defaultProvider || 'default-provider';
  const enabled = policies.filter(p => p.enabled).sort((a, b) => a.priority - b.priority);
  if (enabled.length === 0) {
    return { allowed: true, action: 'allow', provider: defaultProvider, reasons: [{ code: 'no-policies', label: 'No enabled policies' }], classifications: [], policyId: null, matchedPolicies: [] };
  }
  const all = detectAll(context.inputText, opts);
  for (const policy of enabled) {
    if (!policyApplies(policy, context)) continue;
    const want = (policy.conditions && policy.conditions.classifications) || [];
    const relevant = all.filter(c => want.includes(c.type));
    if (relevant.length === 0) continue; // detection is decoupled from reaction

    const action = (policy.actions && policy.actions.default) || 'redact';
    const provider = action === 'block' ? 'none' : ((policy.actions && policy.actions.provider) || defaultProvider);
    const token = (policy.actions && policy.actions.redactPattern) || '***REDACTED***';
    const decision = {
      allowed: action === 'allow',
      action,
      provider,
      reasons: relevant.map(c => ({ code: `detected-${c.type}`, label: `Detected ${c.type}`, detail: c.evidence })),
      classifications: relevant.map(c => ({ type: c.type, confidence: c.confidence, evidence: c.evidence })),
      policyId: policy.id,
      policyName: policy.name,
      policyPriority: policy.priority,
      matchedPolicies: [policy.id],
    };
    if (action === 'redact') decision.redactedText = redactSpans(context.inputText, relevant, token);
    return decision; // FIRST MATCH WINS
  }
  return { allowed: true, action: 'allow', provider: defaultProvider, reasons: [{ code: 'no-match', label: 'No policies matched' }], classifications: [], policyId: null, matchedPolicies: [] };
}
