// Copyright (c) 2023-present Plane Software, Inc. and contributors
// SPDX-License-Identifier: AGPL-3.0-only
// See the LICENSE file for details.
// Run from Plane root. No remote connections, no user profile or repo writes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = process.cwd();
const req = createRequire(root + "/apps/web/package.json");
const { chromium } = req(root + "/node_modules/.pnpm/playwright-core@1.65.0/node_modules/playwright-core");
const { build } = req(root + "/node_modules/.pnpm/esbuild@0.28.1/node_modules/esbuild");
const here = fileURLToPath(new URL(".", import.meta.url));
const ref = "221acb411d57bb108a92b4c5c4dc672d6bc2d812";
const storeFile = "apps/web/store/pages/project-page.store.ts";
const source = execFileSync("git", ["show", ref + ":" + storeFile], { encoding: "utf8" });
const bench = readFileSync(here + "pages.mjs", "utf8");
const fixture = bench.slice(bench.indexOf("function row(i)"), bench.indexOf("function instantiate("));
const sourcesByVariant = new Function(
  "baseline",
  bench.slice(bench.indexOf("const normalized ="), bench.indexOf("assert.equal(new Set")) +
    "return {baseline, shared, names}"
)(source);
const entry = readFileSync(here + "ui.jsx", "utf8");
const web = root + "/apps/web/";
const aliases = {
  "@plane/constants": "export * from './packages/constants/src/page'; export * from './packages/constants/src/user'",
  "@plane/types": "export * from './packages/types/src/project/projects'",
  "@plane/utils": "export * from './packages/utils/src/page'; export {cn} from './packages/utils/src/common'",
  "@plane/blocks/layout":
    "export * from './packages/blocks/src/layout/row/row'; export * from './packages/blocks/src/layout/control-link/control-link'",
  "@/hooks/store":
    "export * from './apps/web/hooks/store/use-page'; export * from './apps/web/hooks/store/use-page-store'",
  "@/lib/store-context": "import {createContext} from 'react'; export const StoreContext=createContext(undefined)",
  "@/hooks/use-app-router": "export const useAppRouter=()=>({})",
  "@/hooks/use-platform-os": "export const usePlatformOS=()=>({isMobile:false})",
  "@/components/pages/list/block-item-action": "export const BlockItemAction=()=>null",
  "@/services/page": "export class ProjectPageService{}",
  "@plane/i18n": "export const useTranslation=()=>({t:x=>x})",
  "@plane/blocks/emoji-icon-picker": "export const Logo=()=>null",
};
const sources = new Set();
const bundle = await build({
  bundle: true,
  target: "chrome130",
  platform: "browser",
  jsx: "automatic",
  write: false,
  minify: true,
  stdin: { contents: fixture + "\n" + entry, loader: "jsx", resolveDir: web },
  define: { "process.env.NODE_ENV": '"production"' },
  nodePaths: [web + "node_modules"],
  logLevel: "silent",
  plugins: [
    {
      name: "plane",
      setup(b) {
        b.onResolve({ filter: /.*/ }, (args) => {
          if (Object.hasOwn(aliases, args.path)) return { path: args.path, namespace: "stub" };
          if (Object.hasOwn(sourcesByVariant, args.path)) return { path: args.path, namespace: "variant" };
          if (args.path.startsWith("@/"))
            return b.resolve("./" + args.path.slice(2), { resolveDir: web, kind: args.kind });
        });
        b.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({
          contents: aliases[args.path],
          loader: "ts",
          resolveDir: root,
        }));
        b.onLoad({ filter: /.*/, namespace: "variant" }, (args) => ({
          contents: sourcesByVariant[args.path],
          loader: "ts",
          resolveDir: web + "store/pages/",
        }));
        b.onLoad({ filter: /\.(tsx|ts)$/ }, (args) => {
          if (!args.path.startsWith(root + "/") || args.path.includes("/node_modules/")) return;
          sources.add(args.path.slice(root.length + 1));
        });
      },
    },
  ],
});
for (const name of sources) {
  assert.equal(readFileSync(name, "utf8"), execFileSync("git", ["show", ref + ":" + name], { encoding: "utf8" }), name);
}
const js = bundle.outputFiles[0].text;
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN ?? "/usr/bin/google-chrome",
  headless: true,
});
const results = [];
const checks = new Map();
const quantile = (arr, p) => arr.toSorted((a, b) => a - b)[Math.ceil(arr.length * p) - 1];
async function run(variant, n, mode, round) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, offline: true });
  try {
    const page = await context.newPage();
    await page.route("**/*", (route) => route.abort());
    const errors = [];
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message.slice(0, 200));
    });
    await page.setContent(
      '<!doctype html><style>body{font:14px sans-serif}.vertical-scrollbar{height:550px;overflow-y:auto}.vertical-scrollbar>div{height:52px}svg{height:16px}input{width:200px}</style><div id="root"></div>'
    );
    await page.addScriptTag({ content: js });
    const c = await context.newCDPSession(page);
    const mem = async () => {
      await c.send("HeapProfiler.collectGarbage");
      return (await c.send("Runtime.getHeapUsage")).usedSize;
    };
    const initial = await mem();
    await page.evaluate((args) => window.setup(...args), [variant, n, mode]);
    const populated = await mem();
    const startup = await page.evaluate(() => window.start());
    const observed = await mem();
    const values = [];
    if (mode === "rows") {
      await page.locator("button").first().click({ timeout: 3000 });
      await page.getByRole("searchbox").focus({ timeout: 3000 });
    }
    const keys = [..."plan", ...Array(4).fill("Backspace")];
    const reps = mode === "rows" ? 4 : 8;
    for (let r = 0; r < reps; r++) {
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        // Each key needs to commit before sampling its rows and entering the next key.
        // oxlint-disable-next-line no-await-in-loop
        if (mode === "rows") await page.keyboard.press(key);
        // oxlint-disable-next-line no-await-in-loop
        const result = await page.evaluate((k) => window.step(k), key);
        const { query, hash, count, ...times } = result;
        assert.equal(query, ["p", "pl", "pla", "plan", "pla", "pl", "p", ""][i]);
        const id = n + "/" + query;
        if (!checks.has(id)) checks.set(id, [count, hash]);
        else assert.deepEqual([count, hash], checks.get(id), id);
        if (r > 0) values.push({ ...times, stable: i >= 2 && i <= 5 });
      }
    }
    await page.evaluate(() => window.tabs());
    const after = await mem();
    await page.evaluate(() => window.end());
    const closed = await mem();
    assert.deepEqual(errors, []);
    const summary = {
      round,
      n,
      mode,
      variant,
      startup_ms: startup.ms,
      initial_rows: startup.count,
      heap_bytes: { initial, populated, observed, after, closed },
      samples: values.length,
    };
    for (const field of ["store", "commit", "residual"])
      for (const name of ["all", "stable", "change"]) {
        const xs = values
          .filter((x) => name === "all" || x.stable === (name === "stable"))
          .map((x) => x[field])
          .filter(Number.isFinite);
        if (xs.length) summary[field + "_" + name] = [quantile(xs, 0.5), quantile(xs, 0.95)].map((x) => +x.toFixed(3));
      }
    console.log(JSON.stringify(summary));
    results.push(summary);
  } finally {
    await context.close();
  }
}
try {
  console.log(
    JSON.stringify({ ref, chrome: browser.version(), react: req("react").version, pinnedSourceCount: sources.size })
  );
  const plans = process.argv.includes("--smoke")
    ? [
        [100, "rows"],
        [100, "store"],
      ]
    : [
        [5000, "store"],
        [100, "rows"],
        [1000, "rows"],
        [5000, "rows"],
      ];
  const variants = ["baseline", "shared", "names"];
  for (const [n, mode] of plans) {
    const rounds = 3;
    for (let r = 0; r < rounds; r++) {
      if (process.argv.includes("--smoke") && r > 0) break;
      // Run variants serially to avoid CPU contention between browser contexts.
      // oxlint-disable-next-line no-await-in-loop
      for (const v of [...variants.slice(r), ...variants.slice(0, r)]) await run(v, n, mode, r);
    }
  }
  console.log(JSON.stringify({ passed: results.length, distinctOutputs: checks.size }));
} finally {
  await browser.close();
}
