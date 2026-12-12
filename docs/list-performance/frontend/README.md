# Project Pages search in the web app

[PR #10630](https://github.com/makeplane/plane/pull/10630) shares one MobX selector for the current project and tab. At 5,000 cached Pages it saved 11.3 ms per search edit in the store. At 100 Pages the saving was under 0.05 ms. The extra cache of lowercased names saved another 3.1 ms in the large case but keeps an entry per selected page and rebuilds the array on title changes. The browser trial below measured the extra memory and the remaining cost of rendering rows.

[The Pages screen](https://github.com/makeplane/plane/blob/221acb411d57bb108a92b4c5c4dc672d6bc2d812/apps/web/components/pages/pages-list-main-content.tsx#L36-L47) reads both the complete and filtered IDs of its current tab. [Both selectors](https://github.com/makeplane/plane/blob/221acb411d57bb108a92b4c5c4dc672d6bc2d812/apps/web/store/pages/project-page.store.ts#L140-L183) enumerate the observable page dictionary and check tab and project membership. The filtered selector repeats this work on search changes even if membership stayed the same. The [store change](https://github.com/makeplane/plane/pull/10630/files) moves that shared work into one observed MobX `computedFn`. It preserves the existing [filtering and ordering functions](https://github.com/makeplane/plane/blob/221acb411d57bb108a92b4c5c4dc672d6bc2d812/packages/utils/src/page.ts#L26-L98).

## Median store time for one search edit, in milliseconds

| Cached pages | Upstream | Lowercase query once | Also share tab rows | Also cache names |
| -----------: | -------: | -------------------: | ------------------: | ---------------: |
|           10 |   0.0089 |               0.0085 |              0.0048 |           0.0045 |
|          100 |   0.0642 |               0.0614 |              0.0158 |           0.0116 |
|        1,000 |   1.5332 |               1.5777 |              0.4356 |           0.2772 |
|        5,000 |  17.1727 |              17.5907 |              5.8763 |           2.7464 |

On the largest fixture, search p95 dropped from 23.26 to 11.83 ms with shared rows. Median time to start observing the pair dropped from 34.12 to 22.17 ms. Toggling one row between public and private took 30.89 and 19.53 ms, respectively. The two latter operations can still exceed one 60 Hz frame before React renders.

## How to reproduce

From the root of a Plane checkout containing `221acb411d57bb108a92b4c5c4dc672d6bc2d812`, use the project's Node 22.22.0 and frozen pnpm dependencies. Set `FE` to the extracted directory containing this note.

```sh
node "$FE/pages.mjs"
node "$FE/pages.mjs" --check-shared
```

[The script](pages.mjs) reads the pinned TypeScript sources via Git and compiles them in memory. It uses Plane's actual ProjectPageStore, ProjectPage, utility functions, MobX and lodash dependencies. It supplies an observable router, a stub service and synthetic pages spanning two projects. An autorun reads both selectors. The benchmark rotates variant order and checks both ordered arrays for equality after every operation, outside the timing window.

- Search uses 20 warmups and 100 timed edits for each variant, replaying ten terms including mixed case, accents, blank and unmatched strings.
- Starting observation uses 8 warmups and 24 samples. Changing membership uses 8 warmups and 40 samples.
- All 12,204 paired output comparisons passed per runtime. They include sorting, dates, favorites, owners, three tabs, empty project, title edit, access changes, archive, project moves, insertion, removal and replacement. The title edit test disposes the page's network-saving reaction first.
- [Node 22 results](node22.txt) are tabulated above. [Node 26 results](node26.txt) are a second run on another runtime. [Store-file TypeScript diagnostics](tscheck.txt) passed with the candidate supplied in memory. The formatted patch passed `git apply --check`.

## Browser verification

The second experiment used headless Chrome 159, production React 19.2.8, MobX and Playwright keyboard input. The browser ran offline in isolated contexts. The [harness](browser.mjs) checks 22 imported Plane sources against the pinned commit and compiles the three store variants in memory. The [observer](ui.jsx) mounts Plane's PageSearchInput, PagesListRoot, PageListBlock, ListItem and their real store hooks, links, tooltips and row components. A small test provider replaces the app shell. The router, network service, translations, custom logos, per-row action menu and site stylesheet are omitted or stubbed.

### Input event to React layout effect

The table reports median and p95 in milliseconds. Timing starts at input event capture and ends at the observer's layout effect after DOM changes. These numbers exclude paint and time spent waiting for the browser to dispatch an event.

| Cached pages | Public rows initially |    Upstream | Shared rows | Shared rows and names |
| -----------: | --------------------: | ----------: | ----------: | --------------------: |
|          100 |                    53 |   0.8 / 1.9 |   0.7 / 1.6 |             0.7 / 1.9 |
|        1,000 |                   529 |  2.8 / 11.4 |  1.9 / 10.6 |            1.1 / 11.9 |
|        5,000 |                 2,649 | 19.1 / 61.8 |  6.7 / 58.7 |            4.3 / 54.3 |

For 5,000 Pages, a separate Chrome run without React measured 8.8 → 1.3 ms per edit at the store. With the list mounted, the synchronous store update inside the input handler took 13.9 → 4.3 ms. Median time to React commit on edits that changed the visible set was 32.0 → 22.4 ms, compared with 13.5 → 4.7 ms on edits that left the set unchanged. The time outside the synchronous store call on result-changing edits was 12.8 → 13.4 ms. That residual includes event handling, React and other work. It does not isolate individual row render times.

### Heap and repeatability

At 5,000 Pages, median JS heap after switching through private, archived and public tabs was 170.30 MiB upstream, 170.06 MiB with shared rows and 170.18 MiB with shared rows and names. After unmounting, with the store still alive, it was 97.24, 97.23 and 97.23 MiB. Each sample follows forced garbage collection. Small heap differences are noisy and a short test cannot establish long-term memory behavior.

[All 36 runs](chrome.txt) passed. Three fresh contexts per variant and size rotated the order each round. Each context typed “plan” and erased it with four backspaces. One warmup sequence preceded 24 measured keys with React or 56 measured updates for store-only runs. After every edit the harness checked the query and compared row count and ID-order hash against the first run. Every rendered link was also compared directly with its expected ID. The table uses the median of each context's nearest-rank p50 and p95 across three contexts. The small sample makes tail numbers indicative.

### Reproduction

Run from the same Plane root as above. The harness uses the esbuild and playwright-core versions in the frozen pnpm installation. Set `CHROME_BIN` if Chrome is installed outside `/usr/bin/google-chrome`.

```sh
node "$FE/browser.mjs" > "$FE/chrome-rerun.txt"
node "$FE/results.mjs" "$FE/chrome-rerun.txt"
```

The [regression test](project-page.store.test.ts) reads membership through a getter in a synthetic observable fixture. The [original store](base.txt) did two initial membership reads. The [candidate](regression.txt) did one initial read, performed no further reads during two searches and remained correct after project move, route change, archive, restore and same-ID replacement. [TypeScript](types-test.txt) and oxlint checks passed on the test file.

The next commands use the repository's existing tsx runner, the Node test API and Plane's built workspace packages. The baseline command intentionally fails the read-count assertion with the original store supplied in memory. The second command tests the current checkout and expects the shared selector patch to be present. The helper temporarily links web dependencies into the extracted experiment directory and removes that link on exit.

```sh
sh "$FE/regression.sh" baseline
sh "$FE/regression.sh"
node "$FE/check-test.mjs"
```

## Next measurement

Shared rows are a reasonable standalone improvement. The extra name cache saves a further 2.4 ms at 5,000 Pages, but adds invalidation and allocation work. Test title edits under realistic live updates before adding it. Large result changes still incur significant UI work. Profile [the list that maps all matching IDs](https://github.com/makeplane/plane/blob/221acb411d57bb108a92b4c5c4dc672d6bc2d812/apps/web/components/pages/list/root.tsx#L26-L37) with production styling and action menus. Trial Plane's [VirtualList](https://github.com/makeplane/plane/blob/221acb411d57bb108a92b4c5c4dc672d6bc2d812/packages/blocks/src/virtual-list/virtual-list.tsx#L39-L91) separately, checking keyboard focus, scrolling and deep links. Synthetic tests cannot establish typical project sizes or deployed user latency.
