# Privacy Notice, BayesOutputGate

This notice describes what data `@takk/bayesoutputgate` processes when you install
and run it. BayesOutputGate is an npm library and CLI that runs entirely inside
your own process and infrastructure. The author (David C Cavalcante) hosts no
service, sees no traffic, and collects no telemetry.

Last updated: **2026-06-24**.

---

## 1. What BayesOutputGate is, and isn't

BayesOutputGate is a library you install and run in your own environment. There is
**no BayesOutputGate cloud**, no account, no sign-up. The author does not host any
endpoint that your installation talks to. BayesOutputGate makes **no outbound network
calls of its own**: it calibrates two hypotheses from the labeled history you supply
and weighs new scores with a Bayes Factor. It does not produce the scores and does
not call out to your infrastructure. The scoring of your outputs, and any model that
produces those scores, belongs entirely to your application.

---

## 2. Data BayesOutputGate processes (in your process)

### 2.1 Scores and labels (in memory)

You feed per-dimension quality scores of an output, and for calibration the known
label (high or low), to `evaluate()` or to a `HypothesisManager`. For each
observation (the dimension names, the score values, and the labels **you** supply),
BayesOutputGate holds in process memory the scores, the calibrated models (a small
set of Beta parameters), and the computed decision. The dimension names are strings
you supply; BayesOutputGate does not interpret them.

### 2.2 In-memory state (default)

By default this state lives only in process memory and is discarded on exit. The
calibration is a small set of numbers, the Beta parameters and weight per dimension,
that you can serialize wherever you like, entirely under your control.

### 2.3 File input (only if you use the node loaders)

If you use the loaders from `@takk/bayesoutputgate/node`, BayesOutputGate **reads**
the history or score file you point it at (a JSON array of labeled observations or
score vectors, or a CSV with a header row of dimension names). It does not write a
store of its own.

**No secrets involved.** The history contains only the dimension names you chose,
the score values, and the labels. No API keys, no raw outputs, no payloads are
involved at any point, because BayesOutputGate never sees them.

A history file reveals operational metadata (which dimensions you score and how good
your outputs were). If your dimension names themselves encode anything sensitive,
that is your choice and your responsibility. Treat the file according to your own
threat model; a typical project simply adds it to `.gitignore`.

### 2.4 Audit log (only if you enable it)

If you record decisions in an `AuditChain` from `@takk/bayesoutputgate/audit`, each
decision is appended to a tamper-evident, hash-chained log. The entry carries the
payload you pass it (for example the action and the Bayes Factor) and an optional,
caller-supplied timestamp. Do not place secrets or personal data in any value you
log. The chain can be serialized and verified locally; it is never transmitted
anywhere.

---

## 3. Data BayesOutputGate does NOT collect

- **No telemetry to the author.** BayesOutputGate makes zero outbound network calls
  to the author's infrastructure. Nothing leaves your process.
- **No analytics.** No usage statistics, no error reporting, no fingerprinting.
- **No third-party SDK that phones home.** BayesOutputGate has zero required runtime
  dependencies. Every `@takk` sibling is an optional peer you install explicitly.

---

## 4. GDPR and LGPD posture

BayesOutputGate processes dimension names, score values, and labels, not end-user
personal data. The history you feed it is **your** data under **your** control, and
the library never persists raw outputs or payloads because it never receives any.

For operators in scope of **GDPR** or **LGPD**:

- **Minimisation**: BayesOutputGate holds only dimension names, score values, labels,
  and timestamps, in memory unless you serialize them yourself.
- **Right to erasure**: discard the history file and any audit chain you saved to
  remove all persisted state.
- **Portability**: the history and the audit chain are plain JSON and portable by
  construction.

If you choose dimension names that contain personal data, that flow is governed by
your own privacy program, not by BayesOutputGate.

---

## 5. Security disclosure

See [`SECURITY.md`](./SECURITY.md) for vulnerability reports and the threat
model. The author can be reached at **davcavalcante@proton.me** (preferred) or
**say@takk.ag** (Takk relay) with the `[SECURITY]` prefix.

---

## 6. Children

BayesOutputGate is developer infrastructure with no user-facing surface and no
features directed at children. It is not intended for direct use by children
under 13.

---

## 7. Changes to this notice

This file is versioned in git alongside the code. Material changes are announced
in [`CHANGELOG.md`](./CHANGELOG.md) and in the next release notes on GitHub.

---

## 8. Contact

- General (author): **davcavalcante@proton.me**
- Takk relay: **say@takk.ag**
- LinkedIn: <https://linkedin.com/in/hellodav>
- Security: **davcavalcante@proton.me** (or **say@takk.ag**) with the
  `[SECURITY]` prefix (see [`SECURITY.md`](./SECURITY.md)).
