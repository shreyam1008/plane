# Work item history: image lookups

Opening a work item [starts two requests](https://github.com/makeplane/plane/blob/08190e956a89c7e1f664a9cd76f246a536837bb2/apps/web/store/issue/issue-details/issue.store.ts#L123-L127) to `GET /api/workspaces/{slug}/projects/{project_id}/issues/{issue_id}/history/`: one for [activities](https://github.com/makeplane/plane/blob/08190e956a89c7e1f664a9cd76f246a536837bb2/apps/web/services/issue/issue_activity.service.ts#L32-L37) and one for [comments](https://github.com/makeplane/plane/blob/08190e956a89c7e1f664a9cd76f246a536837bb2/apps/web/services/issue/issue_comment.service.ts#L36-L41). On [preview at 08190e956](https://github.com/makeplane/plane/commit/08190e956a89c7e1f664a9cd76f246a536837bb2), one uploaded workspace logo caused 100 separate `file_assets` reads for 100 activities. A project cover and four authors with uploaded avatars brought that to 300 reads for six images.

[The patch](https://github.com/shreyam1008/plane/commit/07f7746513d4107470151693777b7f596182a939) prefetches the linked assets on the users, projects and workspaces already selected by the view. A merged request shares the batches across activities and comments. These are database reads of image metadata. The endpoint returns URLs and never downloads the image files.

For 100 activities and 20 comments, the median time for both [concurrent HTTP requests](#loopback-http) to finish was 241 → 100 ms with all three image types, 151 → 98 ms with just a logo and about 97 ms on both versions without uploaded images.

## Reproduce

Use a clean Plane checkout with Docker Compose and `apps/api/.env` prepared per [CONTRIBUTING.md](../../CONTRIBUTING.md). The evidence branch contains both the patch and the scripts. From the repository root:

```sh
git fetch https://github.com/shreyam1008/plane.git history-asset-evidence
git switch --detach FETCH_HEAD
sh docs/issue-history/run.sh
```

The script needs the `08190e956` commit available locally. It starts a separate Compose project, runs the comparison and tears down its test services. It mounts the original view from Git and swaps only `IssueActivityEndpoint.get` between requests. Both versions use the same records, URLs, middleware, permission checks and serializers. Each pair must return HTTP 200 and identical uncompressed body bytes.

Plane's pytest configuration normally creates the test schema directly. Pass `--migrations` to build a fresh database from the migrations instead. To run only the workspace logo cases:

```sh
sh docs/issue-history/run.sh --migrations -k logo
```

## Measurements

December 20, 2026. Shared Linux x86-64 host, Plane's test containers, Python 3.12.5, Django 5.2.20, PostgreSQL 15.7. Each pair below is **preview → patch**. Times are medians in milliseconds for synthetic data. Production load, latency to a remote database and browser rendering are outside the measurement. Small timing differences varied between runs.

### Django test client

[benchmark.py](benchmark.py) uses Plane's `session_client` fixture, which sets the user with `force_authenticate`. `CaptureQueriesContext` counts SQL in a separate request. After three warm-ups per version, the script times 20 GETs per version through response rendering, alternating which version goes first. It checks the body after timing. Authors rotate across four project members. “All” means an uploaded avatar for each, a project cover and a workspace logo. A plain URL or a missing link needs no image query. The fixtures create `FileAsset` records marked as uploaded; no file upload or object storage access is timed.

| Images              | Activities | Comments | Total SQL | Asset reads |   Default (ms) | Migrations (ms) |
| ------------------- | ---------: | -------: | --------: | ----------: | -------------: | --------------: |
| None                |          0 |        0 |     5 → 5 |       0 → 0 |    6.53 → 6.36 |     6.51 → 5.85 |
| None                |          1 |        0 |     6 → 6 |       0 → 0 |    8.98 → 8.51 |     7.85 → 7.72 |
| None                |         10 |        0 |     6 → 6 |       0 → 0 |   10.08 → 9.56 |    10.17 → 9.65 |
| None                |        100 |        0 |     6 → 6 |       0 → 0 |  21.88 → 21.44 |   20.73 → 21.02 |
| None                |          0 |       20 |     6 → 6 |       0 → 0 |  12.48 → 11.68 |   12.24 → 12.23 |
| One of four avatars |        100 |        0 |    31 → 7 |      25 → 1 |  35.30 → 21.46 |   36.33 → 21.59 |
| Logo                |        100 |        0 |   106 → 7 |     100 → 1 |  68.11 → 22.04 |   68.11 → 21.97 |
| Cover               |        100 |        0 |   106 → 7 |     100 → 1 |  69.69 → 22.26 |   67.99 → 21.79 |
| Four avatars        |        100 |        0 |   106 → 7 |     100 → 1 |  69.21 → 22.15 |   70.59 → 22.75 |
| All                 |          1 |        0 |     9 → 9 |       3 → 3 |  10.48 → 10.49 |   10.00 → 10.34 |
| All                 |         10 |        0 |    36 → 9 |      30 → 3 |  24.07 → 11.43 |   24.72 → 12.23 |
| All                 |        100 |        0 |   306 → 9 |     300 → 3 | 153.00 → 24.15 |  158.14 → 25.44 |
| All                 |          0 |        1 |     9 → 9 |       3 → 3 |  11.09 → 11.03 |   11.31 → 11.35 |
| All                 |          0 |       20 |    66 → 9 |      60 → 3 |  40.35 → 14.14 |   40.26 → 14.43 |
| All                 |          0 |      100 |   306 → 9 |     300 → 3 | 159.71 → 26.81 |  162.76 → 28.06 |
| All                 |        100 |       20 |  367 → 10 |     360 → 3 | 187.01 → 30.16 |  196.88 → 31.35 |

The last row requests a single merged response. The two filtered requests each have their own image batches. With no uploaded images or just one row, the SQL counts stayed the same.

### Loopback HTTP

[live.py](live.py) signs a test user into the local Django server and requests gzip responses for one author, 100 activities and 20 comments. Each median covers ten samples per version after two warm-ups, in alternating order. The clock includes the local HTTP round trip, session handling, compression and decompression. “Concurrent” measures wall time from dispatching both filtered GETs on two threads until both finish. Each response is checked against the bytes from its individual request.

| Images | Request        |    Default (ms) | Migrations (ms) |
| ------ | -------------- | --------------: | --------------: |
| None   | 100 activities |   87.81 → 82.03 |   89.66 → 88.06 |
| None   | 20 comments    |   71.91 → 72.07 |   76.61 → 75.49 |
| None   | Merged         |   96.03 → 96.88 |  100.15 → 97.78 |
| None   | Concurrent     |   97.43 → 97.49 | 101.45 → 100.44 |
| Logo   | 100 activities |  132.95 → 87.79 |  137.97 → 92.47 |
| Logo   | 20 comments    |   84.43 → 75.85 |   86.93 → 76.53 |
| Logo   | Merged         | 158.75 → 101.89 | 153.20 → 103.16 |
| Logo   | Concurrent     |  151.12 → 97.74 |  159.12 → 98.88 |
| All    | 100 activities |  220.52 → 89.15 |  220.80 → 93.05 |
| All    | 20 comments    |  106.27 → 77.47 |  105.04 → 79.07 |
| All    | Merged         | 248.79 → 100.42 | 259.53 → 103.03 |
| All    | Concurrent     | 240.59 → 100.43 | 251.29 → 107.57 |

### Samples

[Default schema](default-samples.txt) · [Migrated schema](migrations-samples.txt). Each file combines the Django client and HTTP measurements from separate test runs. The lines contain only fixture labels, counts and timings:

```text
HISTORY images activities comments version queries asset_reads bytes median_ms sample_1 … sample_20
LIVE images request rows version bytes median_ms sample_1 … sample_10
```

`bytes` is the decoded body length, summed over the two responses in the concurrent case. Each version uses the same data within a run.

## Verification

- [parity.py](parity.py) covers 27 combinations: activity-only, comment-only and merged history; normal, archived and Intake work items; uploaded, legacy and empty image fields. Each case checks the initial response, a `created_at__gt` refresh and an empty refresh. Checks include interleaved timestamps, missing actors, different authors, excluded activity fields, reactions, Intake source data, and decoded gzip content.
- The [contract test](../../apps/api/plane/tests/contract/app/test_issue_history_app.py) checks image URLs and compares query counts before and after adding a second activity and comment. Against the base, both filtered calls grew from 9 to 12 statements and merged history grew from 13 to 19. Removing any one of the three prefetch calls from the patch also failed all three cases.
- A preliminary check with 100 activities and all images took 29.43 ms using `select_related` for the three image links and 25.07 ms using nested prefetches. Joins repeated the asset metadata on every row. With one activity and no images, a separate comparison took 9.58 ms on the base, 10.95 ms with unconditional nested prefetches and 9.52 ms with conditional prefetches. This motivated filtering out empty links before batching.

### Repository checks

The five focused files below passed on the patch (49 cases). The first three also passed with `--migrations --create-db` (37 cases). Ruff lint, formatting of both modified Python files, `pnpm check --force` and the hardcoded string check against `upstream/preview` passed.

| Full API suite | Passed | Failed | Warnings |
| -------------- | -----: | -----: | -------: |
| `08190e956`    |  2,200 |      6 |      216 |
| `07f774651`    |  2,203 |      6 |      216 |

Both full runs failed on the same test IDs, source lines and assertions:

| File                                                | Cases                                                                           | Observed on both revisions         |
| --------------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------- |
| `contract/api/test_generic_asset_patch_scope.py`    | `test_uploader_can_confirm_own_upload`, `test_patch_does_not_unset_is_uploaded` | 403, expected 204                  |
| `contract/api/test_module_reorder.py`               | `test_update_sort_order_changes_manual_list_order`                              | UUID objects compared with strings |
| `contract/app/test_static_asset_disposition_app.py` | `test_spaces_asset_disposition_follows_allow_list` for PNG and SVG              | 404, expected 302                  |
| `contract/app/test_undecorated_action_authz_app.py` | `TestWorkItemByIdentifierGuestScope::test_non_member_is_refused`                | 404, expected 403                  |

### Local test commands

Run from the repository root on the fix branch. Use a dedicated Compose project for each revision. The focused suite covers history, project and guest visibility, and linked images.

```sh
export COMPOSE_PROJECT_NAME="plane-history-check-$$"
docker compose -f docker-compose-test.yml run --rm --build api-tests pytest -q --tb=short \
    plane/tests/contract/app/test_issue_history_app.py \
    plane/tests/contract/app/test_issue_history_scope_app.py \
    plane/tests/contract/app/test_guest_issue_subresource_scope_app.py \
    plane/tests/contract/app/test_entity_asset_link_scope_app.py \
    plane/tests/contract/app/test_user_owned_fk_scope_app.py
docker compose -f docker-compose-test.yml run --rm api-tests pytest -q --tb=short
docker compose -f docker-compose-test.yml down -v
```
