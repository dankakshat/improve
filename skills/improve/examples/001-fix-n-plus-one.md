---
id: "001"
title: "Batch project owner lookups in listProjects to fix N+1 queries"
status: open
priority: P1
effort: S
category: performance
targets:
  - src/services/projects.ts
  - src/services/users.ts
  - tests/services/projects.test.ts
depends_on: []
---

# 001: Batch project owner lookups in listProjects to fix N+1 queries

## Context & Evidence

`listProjects` fetches up to 100 project rows in a single query, then awaits `findUserById(project.ownerId)` inside `Promise.all(projects.map(...))`, issuing one database query per project row (`N + 1` queries per request).

- **Observed at:** `src/services/projects.ts#L42-L54` (`listProjects`)
- **Related helper:** `src/services/users.ts#L18-L25` (`findUserById`)
- **Impact:** A page of 50 projects triggers 51 SQL queries instead of 2, increasing p95 latency and saturating the connection pool under concurrent traffic.

```ts
// src/services/projects.ts#L42-L54
export async function listProjects(orgId: string) {
  const rows = await db.projects.findMany({ where: { orgId }, take: 100 });
  return Promise.all(
    rows.map(async (project) => ({
      ...project,
      owner: await findUserById(project.ownerId),
    })),
  );
}
```

## Scope & Non-Goals

### In Scope
- Add `findUsersByIds(ids: string[])` in `src/services/users.ts` using a single `in` query and deduplicated IDs.
- Update `listProjects` in `src/services/projects.ts` to batch-fetch owners and map them by `id` (`null` fallback if missing).
- Add a unit test verifying query count stays constant (`2` queries) regardless of project count.

### Out of Scope (Do Not Touch)
- Do not change the return shape of `listProjects` or modify `findUserById`.
- Do not migrate other endpoints (`getProjectById`, `listTasks`) or alter database schema/indexes.

## Implementation Steps

1. In `src/services/users.ts`, export `findUsersByIds(ids: readonly string[]): Promise<Map<string, User>>`:
   - Deduplicate `ids` and return an empty `Map` immediately if the deduplicated array is empty (avoiding an empty `IN ()` query).
   - Query `db.users.findMany({ where: { id: { in: uniqueIds } } })` and index results into a `Map<string, User>` keyed by `user.id`.
2. In `src/services/projects.ts`, update `listProjects`:
   - Collect `rows.map((p) => p.ownerId).filter(Boolean)` and call `findUsersByIds(ownerIds)` once.
   - Map each row synchronously using `ownersById.get(project.ownerId) ?? null`.
3. In `tests/services/projects.test.ts`, add a test with 10 projects across 3 unique owners:
   - Assert `db.users.findMany` is called once (with the 3 deduplicated IDs) and `db.users.findUnique` / `findUserById` is called `0` times.
   - Assert missing owner IDs resolve to `owner: null`.

## Verification

Run these commands after implementing the changes:

```bash
npm test -- tests/services/projects.test.ts
npm run typecheck
```

## Acceptance Criteria

- [ ] `findUsersByIds` handles empty input (`[]`) without issuing a database query and deduplicates repeated IDs.
- [ ] `listProjects` performs at most 2 database queries regardless of the number of returned projects.
- [ ] Returned objects preserve the exact `{ ...project, owner }` shape, returning `null` when an owner record is absent.
- [ ] All commands in **Verification** pass cleanly.
