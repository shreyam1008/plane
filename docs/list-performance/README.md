# Plane list performance measurements

Four independent changes based on [preview at 221acb4](https://github.com/makeplane/plane/commit/221acb411d57bb108a92b4c5c4dc672d6bc2d812). These numbers come from local tests with synthetic data on a shared host. They describe the fixtures below. They do not establish deployed latency or typical project sizes.

| Pull request                                            | Scenario                                    | SQL statements |              Time |
| ------------------------------------------------------- | ------------------------------------------- | -------------: | ----------------: |
| [#10626](https://github.com/makeplane/plane/pull/10626) | 100 work items                              |       210 → 10 | 107.71 → 31.50 ms |
| [#10627](https://github.com/makeplane/plane/pull/10627) | 100 Pages                                   |          6 → 4 |  45.17 → 12.34 ms |
| [#10627](https://github.com/makeplane/plane/pull/10627) | 100 versions                                |          3 → 3 |   21.37 → 6.73 ms |
| [#10628](https://github.com/makeplane/plane/pull/10628) | 100 Intake issues                           |       410 → 12 | 267.63 → 29.14 ms |
| [#10630](https://github.com/makeplane/plane/pull/10630) | 5,000 Pages, median search edit             |              — |     19.1 → 6.7 ms |
| [#10630](https://github.com/makeplane/plane/pull/10630) | 5,000 Pages, edits changing results, median |              — |    32.0 → 22.4 ms |
| [#10630](https://github.com/makeplane/plane/pull/10630) | 5,000 Pages, all edits, p95                 |              — |    61.8 → 58.7 ms |

The backend rows show median Django test client GET times through rendering. The last three rows measure input events through React's layout effect in Chrome, before paint. Half the edits changed the visible results. [The web report](frontend/README.md) includes the benchmark, smaller fixtures, heap measurements and remaining rendering cost.

## Backend reproduction

Use a local Plane development checkout prepared per [CONTRIBUTING.md](../../CONTRIBUTING.md). Keep this evidence directory available outside the checkout when comparing revisions. You can export just the scripts and results with `git archive list-performance-benchmarks:docs/list-performance | tar -x -C "$EVIDENCE"` into an empty directory. From the repository root, set `EVIDENCE` to the absolute path of that directory. Run on the base and then on the indicated revision. The following example uses the work item fixture. Use the same command with the other scripts in the table. Use a fresh test stack for each run to avoid sharing the test client's rate limit.

```sh
export COMPOSE_PROJECT_NAME=plane_list_measurements
export CASE=time10623.py
(
  set -eu
  target=apps/api/plane/tests/bench_list.py
  test ! -e "$target"
  cp "$EVIDENCE/backend/$CASE" "$target"
  trap 'rm -f -- "$target" && docker compose -f docker-compose-test.yml down -v' EXIT
  docker compose -f docker-compose-test.yml run --rm --build api-tests pytest -qs plane/tests/bench_list.py
)
```

| Script                               | Compare with base                                                                                         | Fixture                                                                                              |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| [time10623.py](backend/time10623.py) | `06d7247`                                                                                                 | 100 work items, one label on every second item and one assignee on every third item                  |
| [time10624.py](backend/time10624.py) | `349c931`                                                                                                 | 100 Pages and 100 versions on one Page. Each uses 16 KiB of text for HTML and JSON plus 8 KiB binary |
| [time10625.py](backend/time10625.py) | `05e30c7`                                                                                                 | Same link distribution as work items, 100 Intake submissions                                         |
| [time9953.py](backend/time9953.py)   | [#9953](https://github.com/makeplane/plane/pull/9953) at `4f1090c`, #10626, then both applied to the base | Page of 20 from 1,000 work items, 4 KiB in each of four description representations                  |

The app endpoints use Plane's authenticated user fixture. Public v1 endpoints use its API key fixture. Each case captures SQL separately, warms up twice and times nine requests. Parsing, assertions and fixture setup are outside the timed region. The script checks the status, result count and repeatability of response values within a run. Fresh fixtures across branches have different UUIDs. A separate paired experiment compared values on the same records by restoring the earlier query and serializer behavior in process.

- [Request results](backend/requests.txt) include 1, 10, 100 and sparse field selections for the two public endpoints. Python 3.12.5, Django 5.2.17 and PostgreSQL 15.7. Only default and selected sparse responses are measured. Explicit expansions can still query per item.
- [Paired comparisons](backend/paired.txt) used seven alternating samples per variant after two warm-ups. All compared JSON values matched. Page metadata and version history also matched across projections, at 49,801 and 36,101 rendered bytes respectively for 100 rows.
- [Validation results](backend/validation.txt) show 2,085 passes on the base and 2,096 with the three backend patches together. Both runs had the same six failures. Both ran `test_deploy_board_identity_readonly_app.py` separately because it generates random parameter IDs, then the rest with six pytest workers. All 11 new cases failed against the base. In a separate check, removing the expansion guard raised the sparse Intake query count from one to three and failed only the new expansion case. Sorting both work item serializer paths by label creation time instead of link creation time failed all three label-order assertions.
- The frontend regression was run manually with Node's test runner and tsx. The hardcoded string check and all 56 forced workspace checks passed.

## Why the implementation changed

These [intermediate measurements](backend/variants.txt) compare alternatives on the same rows in a single process. They cover a different sample or measurement boundary from the separate revision runs above.

| Experiment at 100 rows            | Earlier versions                                                                                                     | Selected approach                                                                                                    |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Work item queryset and serializer | 203 SQL statements originally, 201 after removing unused prefetches and 3 with full through rows                     | 3 statements with key columns only. Median 32.63 ms across ten samples, compared with 34.53 ms for full through rows |
| Project Pages request             | 68.37 ms originally and 46.06 ms deferring bodies alone                                                              | 20.59 ms also skipping unused joins and prefetches. Nine measured samples                                            |
| Intake queryset and serializer    | 401 statements originally, 301 with the UUID source change, 201 adding the state join, 3 adding full link prefetches | 3 with key columns only. Median 26.22 ms across seven samples, compared with 35.93 ms for full links                 |
| Intake, only ID and inbox         | 101 statements originally, 1 with the UUID change                                                                    | 1 without object joins. Median 3.94 ms, compared with 10.46 ms retaining the joins                                   |

## Interaction with pagination

Testing the two changes independently separates query count from the cost of constructing model instances. Counting loaded models used a separate instrumented request, outside the timed loop. No code from #9953 is in #10626.

| Applied diff | SQL statements | Issue instances loaded | Median GET |
| ------------ | -------------: | ---------------------: | ---------: |
| Base         |             50 |                  1,020 |  124.05 ms |
| #10626 only  |             10 |                  1,020 |  106.68 ms |
| #9953 only   |             50 |                     20 |   46.31 ms |
| Both         |             10 |                     20 |   40.83 ms |

The two changes address different costs. Counts and model loads were consistent with the separate tests. The 118 focused pagination and work item serializer cases passed with both diffs. Small timing differences should be interpreted cautiously.
