# Audit Tracks Reference

Use these 9 engineering tracks during `/improve`, `/improve quick`, `/improve deep`, and `/improve branch`. Focus on concrete, verifiable defects and high-leverage improvements — never generic advice or cosmetic formatting opinions.

---

## 1. Correctness & Edge Cases
- Off-by-one bounds, null/undefined dereferences, unhandled empty collections, timezone/UTC vs. local date bugs.
- Race conditions, missing locks/transactions, non-atomic read-modify-write sequences, stale closures.
- Silent failure modes: swallowed exceptions (`catch {}`), missing `await`, ignored return codes or partial writes.
- Inconsistent state transitions or invalid assumptions about input shape/ordering.

## 2. Security & Access Control
- Missing authentication, authorization, or tenant/ownership checks on endpoints, actions, or queries.
- Injection vectors: SQL/NoSQL string interpolation, shell command injection, unsanitized HTML/XSS, path traversal (`../`), SSRF.
- Secrets handling: hardcoded keys/tokens, secrets logged to stdout, overly permissive CORS/cookies/CSP.
- Missing rate limits or unbounded payload/file-upload sizes on public routes.

## 3. Performance & Resource Usage
- N+1 database/API queries inside loops; missing batching, pagination, or indexes on filtered/sorted columns.
- Unbounded in-memory caches, unclosed file handles/sockets/streams, event-listener leaks.
- Synchronous blocking I/O on hot request paths; redundant work or missing memoization.
- Frontend bundle bloat, unoptimized waterfalls, unnecessary full-tree re-renders.

## 4. Reliability & Error Handling
- Missing timeouts, retries with backoff, or circuit breakers on external network/DB calls.
- Unvalidated environment variables at startup (failing late at runtime instead of failing fast).
- Non-idempotent webhooks, queue consumers, or retryable jobs lacking deduplication keys.
- Missing graceful shutdown (`SIGTERM`) or cleanup on abort/cancellation.

## 5. Test Coverage & Verification Gaps
- Critical business logic, auth guards, billing/state machines, or parsers lacking unit/integration tests.
- Flaky tests relying on wall-clock sleeps, external network calls, or shared mutable global state.
- Tests that mock away the system under test or assert trivial tautologies without testing failure paths.

## 6. Architecture & Maintainability
- Duplicated non-trivial logic drifting across modules that should share one well-tested helper.
- Circular dependencies, leaky abstractions, god modules mixing transport, domain logic, and persistence.
- Dead code, unreachable branches, or abandoned feature flags still branching production behavior.

## 7. Dependencies & Runtime Health
- Deprecated, unmaintained, or duplicated packages serving identical roles.
- Version mismatches between lockfiles, `engines`, CI matrices, and local runtime expectations.
- Build scripts or tooling configs with broken paths, missing strict checks, or suppressed warnings hiding bugs.

## 8. Developer Experience & Observability
- Unstructured or missing error context in logs (swallowing stack traces or request/job IDs).
- Missing health checks, metrics, or actionable startup diagnostics when configuration is incomplete.
- Confusing or broken local dev scripts, missing seed/reset commands, or slow feedback loops.

## 9. Documentation & Contracts
- Drifted API docs, schemas, OpenAPI/TypeScript types, or README commands that fail against current code.
- Undocumented non-obvious invariants, environment variables, or migration steps required for deployment.
