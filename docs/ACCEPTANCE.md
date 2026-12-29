# Acceptance evidence

How each criterion in [SPEC.md](../SPEC.md) is proven. **Pending** means it needs a live run or a push that has not happened.

| Criterion | Evidence |
|---|---|
| AC-1 | `tests/graph.test.ts`: contract tests; five-result limit |
| AC-2 | `tests/graph.test.ts`: search terms; site-limited search; results outside the site. Live: pending |
| AC-3 | `tests/assistant.test.ts`: search replies. Evaluation: `find-09` |
| AC-4 | `tests/graph.test.ts`: real client create. `tests/assistant.test.ts`: collecting details |
| AC-5 | `tests/cards.test.ts`: every field shown exactly. `tests/assistant.test.ts`: confirmation. `tests/endpoint.test.ts`: Confirm and Cancel buttons |
| AC-6 | `src/planner/planner.ts` has no create action. `tests/assistant.test.ts`: untrusted planner output |
| AC-7 | `tests/assistant.test.ts`: double click, expiry, other user or chat, change. `tests/live.test.ts`: `/logout` discards the draft |
| AC-8 | `tests/graph.test.ts`: create errors and time limit. `tests/assistant.test.ts`: unknown outcome |
| AC-9 | `tests/graph.test.ts`: contract tests run against both clients |
| AC-10 | CI runs with no `.env`, once pushed. Pending |
| AC-11 | `tests/graph.test.ts`: mock client. `tests/endpoint.test.ts`: switching user, mock label |
| AC-12 | `tests/config.test.ts`. `tests/endpoint.test.ts`: refuses to start |
| AC-13 | `tests/live.test.ts`, with a simulated token service. Live: pending |
| AC-14 | README, Permissions |
| AC-15 | `tests/assistant.test.ts`: same reply. Evaluation: `restricted-01` to `05`. Live: pending |
| AC-16 | `.gitignore`; `tests/live.test.ts`: log contents, including after a crash; CI secret scan |
| AC-17 | `tests/graph.test.ts`: error mapping and retries. `tests/assistant.test.ts`: Graph failures |
| AC-18 to AC-20, AC-33 | `eval/cases.json`, checked by `tests/evaluation.test.ts` |
| AC-21 | `npm run eval`, part of `npm run check` |
| AC-22 | `eval/run.ts`. Model run: pending |
| AC-23 | `tsconfig.json`, `package.json` |
| AC-24 | `.github/workflows/ci.yml`. First run: pending |
| AC-25 | `tests/endpoint.test.ts` |
| AC-26, AC-27 | README |
| AC-28 | [RUNNING.md](RUNNING.md) |
| AC-29 | No remote is configured |
| AC-30 | `src/server.ts`; `tests/endpoint.test.ts`: listens on this computer only |
| AC-31 | `tests/assistant.test.ts`: untrusted planner output. `tests/planner.test.ts`: model planner |
| AC-32 | `tests/live.test.ts`: declines in a group |
| AC-34 | `scripts/make-policy-files.ts` |
| AC-35 | [RUNNING.md, step 8](RUNNING.md#step-8-run-the-live-checks). Pending |
| AC-36 | Applies when evidence is published |
| AC-37 | This file |
