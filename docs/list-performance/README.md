# Plane list performance measurements

Four independent changes based on [preview at 221acb4](https://github.com/makeplane/plane/commit/221acb411d57bb108a92b4c5c4dc672d6bc2d812). These numbers come from local tests with synthetic data on a shared host. They describe the fixtures below. They do not establish deployed latency or typical project sizes.

| Pull request                                            | Scenario                         | SQL statements |       Median time |
| ------------------------------------------------------- | -------------------------------- | -------------: | ----------------: |
| [#10626](https://github.com/makeplane/plane/pull/10626) | 100 work items                   |       210 → 10 | 107.71 → 31.50 ms |
| [#10627](https://github.com/makeplane/plane/pull/10627) | 100 Pages                        |          6 → 4 |  45.17 → 12.34 ms |
| [#10627](https://github.com/makeplane/plane/pull/10627) | 100 versions                     |          3 → 3 |   21.37 → 6.73 ms |
| [#10628](https://github.com/makeplane/plane/pull/10628) | 100 Intake issues                |       410 → 12 | 267.63 → 29.14 ms |
| [#10630](https://github.com/makeplane/plane/pull/10630) | Search across 5,000 cached Pages |              — |     19.1 → 6.7 ms |

The backend rows use Django test client GETs through rendering. The last row runs in Chrome and measures the input event through React's layout effect. [The web report](frontend/README.md) includes the benchmark, smaller fixtures, heap measurements and remaining rendering cost. The 5,000-Page p95 remained high at 58.7 ms.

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
| [time10623.py](backend/time10623.py) | `20ff383`                                                                                                 | 100 work items, one label on every second item and one assignee on every third item                  |
| [time10624.py](backend/time10624.py) | `98ce84f`                                                                                                 | 100 Pages and 100 versions on one Page. Each uses 16 KiB of text for HTML and JSON plus 8 KiB binary |
| [time10625.py](backend/time10625.py) | `4af464b`                                                                                                 | Same link distribution as work items, 100 Intake submissions                                         |
| [time9953.py](backend/time9953.py)   | [#9953](https://github.com/makeplane/plane/pull/9953) at `4f1090c`, #10626, then both applied to the base | Page of 20 from 1,000 work items, 4 KiB in each of four description representations                  |

The app endpoints use Plane's authenticated user fixture. Public v1 endpoints use its API key fixture. Each case captures SQL separately, warms up twice and times nine requests. Parsing, assertions and fixture setup are outside the timed region. The script checks the status, result count and repeatability of response values within a run. Fresh fixtures across branches have different UUIDs. A separate paired experiment compared values on the same records by restoring the earlier query and serializer behavior in process.

- [Request results](backend/requests.txt) include 1, 10, 100 and sparse field selections for the two public endpoints. Python 3.12.5, Django 5.2.17 and PostgreSQL 15.7. Only default and selected sparse responses are measured. Explicit expansions can still query per item.
- [Paired comparisons](backend/paired.txt) used seven alternating samples per variant after two warm-ups. All compared JSON values matched. Page metadata and version history also matched across projections, at 49,801 and 36,101 rendered bytes respectively for 100 rows.
- [Validation results](backend/validation.txt) show the same six failing tests in both revisions. The unchanged base ran one module with random parameter IDs separately and the rest with six pytest workers. All three backend patches together used the repository's full Docker Compose command and passed 2,095 tests. All ten new regression cases failed before the fixes. The frontend change also passed the store regression, the hardcoded string check, and all 56 forced workspace checks.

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
