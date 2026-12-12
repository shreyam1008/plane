# Kanban card placement

[Issue #10636](https://github.com/makeplane/plane/issues/10636) compares [preview at 221acb4](https://github.com/makeplane/plane/commit/221acb411d57bb108a92b4c5c4dc672d6bc2d812) with [the proposed change at d77e23e](https://github.com/shreyam1008/plane/commit/d77e23e349dd50c15430a473b46bf997df0a8d6c). The fixture, logs and screenshots live on this separate branch of the fork.

Open the project board. Group by State and select **Display → Order by → Manual**. With A, B and C in Todo, drag A to the lower half of B. The blue insertion line should sit under B and the result should be B, A, C. In the recording A is WEB-51 and B is WEB-50.

![The same downward drag on both builds. The baseline leaves WEB-51 first. The patch puts it second.](comparison.gif)

[Pointer over B](comparison-hover.png) · [After release](comparison-end.png) · [Dark theme](after-dark-hover.png)

## Results

| Check                                                             |                                Preview |                 Patch |
| ----------------------------------------------------------------- | -------------------------------------: | --------------------: |
| Gestures meeting all applicable UI, order and update assertions   |                                  12/39 |                 39/39 |
| Correct order after a separate app API replay and fresh GET       |                                  17/39 |                 39/39 |
| PATCH requests for those 39 cases                                 |                                     35 |                    27 |
| Visible line at the same position throughout a 13-point gap sweep | 10 missing, 2 different line positions | 13/13 at one position |
| Movement of other card tops during hover                          |                                   0 px |                  0 px |

The [before](before.jsonl) and [after](after.jsonl) logs record each expected order, DOM result, write count, payload and any failed assertion. A missing line, an unnecessary write or an incorrect order can each fail a browser case. The database row counts only the resulting order. All three columns start with synthetic items, with 1, 2 and 3 representing A, B and C. The two-lane cases split items by priority.

Cases include both card halves, short and long titles, the first and last visible cards, gaps, a rapid release, crossing the midpoint repeatedly, Escape, dropping back onto the source, read-only cards, disabled groups with and without a warning, cross-column and cross-swimlane moves, dark mode and Last created ordering. The automatic-order test also switches back to Manual on a fresh API read. The old drop changed A, B, C to C, A, B. The patch keeps A, B, C.

### Repeated drags

| Gesture                                     | Correct before → after | Before p50 / p95 (ms) | After p50 / p95 (ms) |
| ------------------------------------------- | ---------------------: | --------------------: | -------------------: |
| Move first down one place                   |           0/30 → 30/30 |             1.4 / 1.6 |            3.1 / 5.4 |
| Move last to the top                        |          30/30 → 30/30 |             1.3 / 2.0 |            1.2 / 1.9 |
| Switch between the top and bottom of a card |           0/30 → 30/30 |             1.2 / 1.4 |            1.3 / 1.9 |

[Before timings](before-metrics.jsonl) · [After timings](after-metrics.jsonl). Each gesture has five warmups followed by 30 measured runs. Timing starts at the trusted drop event and ends in the React layout effect following the simulated update. It excludes paint, network and backend work. The old downward drop left the visible order unchanged, while the patch actually moves the card. The results demonstrate placement accuracy and stable hover geometry. They do not establish a speedup.

## Reproduce

Use a Plane checkout with the candidate code present, both commits locally available and dependencies installed from the frozen lockfile. The bundler resolves imports against the checked-out tree before loading each file from the requested Git revision. Copy this evidence directory outside the checkout and set `K` to its absolute path. Run commands from the Plane repository root. Tested with Node 22.22.0, Chrome 159, React 19.2.8 and Playwright Core 1.65.0. Set `CHROME_BIN` to override `/usr/bin/google-chrome`.

```sh
C=d77e23e349dd50c15430a473b46bf997df0a8d6c
LABEL=before node "$K/kanban.mjs" > "$K/before.jsonl"
REF="$C" LABEL=after node "$K/kanban.mjs" --verify > "$K/after.jsonl"
TRIALS=30 node "$K/kanban.mjs" > "$K/before-metrics.jsonl"
TRIALS=30 REF="$C" node "$K/kanban.mjs" --verify > "$K/after-metrics.jsonl"
```

[The driver](kanban.mjs) uses mouse input in an offline Chrome context. [The fixture](board.jsx) mounts Plane's Kanban components, drag adapter, group drop handler and store sorter. Routing, application state, workflow flags, permissions, unrelated controls and the update service are stubbed. The toolbar and orange pointer are part of the fixture. To reproduce the comparison with FFmpeg, run the following commands. Frames pause at key moments for readability.

```sh
LABEL=baseline node "$K/demo.mjs"
LABEL=candidate REF="$C" node "$K/demo.mjs"
sh "$K/compare.sh"
```

### Check persistence separately

[The pytest replay](test_kanban_replay.py) maps synthetic IDs to records in a disposable project. Each case starts with fresh ranks. It applies the recorded payload through Plane’s app API where a write occurred, requests the sorted work items again, and checks the stored ranks, priority and grouping. The authenticated client represents a project admin. Deferred task dispatch and host resolution are stubbed. All recorded PATCH requests returned 204. All reads succeeded. [Replay output](replay.txt).

The run used Plane’s API at 221acb4, Django 5.2.17 and PostgreSQL 15.7 on an isolated Compose network with temporary data. Use Plane’s API test setup with test-only settings and a fresh Compose project name to repeat.

```sh
docker compose -p kanban10636replay -f docker-compose-test.yml run --rm -T --build \
  -v "$K:/code/plane/tests/kanban:ro" api-tests \
  pytest -qs --tb=short plane/tests/kanban/test_kanban_replay.py
docker compose -p kanban10636replay -f docker-compose-test.yml down -v
```

These checks cover desktop mouse input and a separate server replay. They do not exercise a live browser-to-server session, touch input, simultaneous edits or unloaded pages. The patch uses Plane's existing floating-point ranks. It does not address the separate case of eventually exhausting precision by repeatedly halving the same interval.
