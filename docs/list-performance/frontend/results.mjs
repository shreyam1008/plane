// Copyright (c) 2023-present Plane Software, Inc. and contributors
// SPDX-License-Identifier: AGPL-3.0-only
// See the LICENSE file for details.
import { readFileSync } from "node:fs";
const log = readFileSync(process.argv[2] ?? new URL("chrome.txt", import.meta.url), "utf8")
  .trim()
  .split("\n")
  .map((s) => JSON.parse(s));
const median = (xs) => xs.toSorted((a, b) => a - b)[1];
for (const n of [100, 1000, 5000])
  for (const mode of ["store", "rows"])
    for (const variant of ["baseline", "shared", "names"]) {
      const group = log.filter((x) => x.n === n && x.mode === mode && x.variant === variant);
      if (!group.length) continue;
      if (group.length !== 3) throw Error("Incomplete");
      const summarize = (fn) => median(group.map(fn));
      const stats = { mode, n, variant };
      for (const key of ["store_all", "commit_all", "commit_stable", "commit_change", "residual_change"])
        if (group[0][key]) stats[key] = [0, 1].map((i) => summarize((x) => x[key][i]));
      stats.heap_mib = ["populated", "observed", "after", "closed"].map((k) =>
        Number((summarize((x) => x.heap_bytes[k]) / 1048576).toFixed(3))
      );
      stats.startup_ms = Number(summarize((x) => x.startup_ms).toFixed(1));
      console.log(JSON.stringify(stats));
    }
