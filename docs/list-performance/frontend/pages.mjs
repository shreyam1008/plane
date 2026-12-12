// Copyright (c) 2023-present Plane Software, Inc. and contributors
// SPDX-License-Identifier: AGPL-3.0-only
// See the LICENSE file for details.
//
// Run from the Plane root after pnpm install --frozen-lockfile.
// Reads pinned git objects and evaluates TypeScript in memory. No writes to Plane.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";

process.env.NODE_ENV = "production";
const req = createRequire(process.cwd() + "/apps/web/package.json");
const ts = req("typescript");
const { autorun, configure, observable, runInAction } = req("mobx");
configure({ disableErrorBoundaries: true, enforceActions: "always" });
const ref = "221acb411d57bb108a92b4c5c4dc672d6bc2d812";
const read = (path) => execFileSync("git", ["show", ref + ":" + path], { encoding: "utf8" });
const modules = {};
function load(path, src = read(path)) {
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    fileName: path,
  });
  const exports = {};
  new Function("require", "exports", outputText)((name) => modules[name] ?? req(name), exports);
  return exports;
}
const deps = Object.fromEntries(
  ["typescript", "mobx", "mobx-utils", "lodash-es", "date-fns"].map((d) => [d, req(d + "/package.json").version])
);
if (!process.argv.includes("--emit-shared")) console.log(JSON.stringify({ node: process.version, ref, deps }));
modules["@plane/constants"] = {
  ...load("packages/constants/src/page.ts"),
  ...load("packages/constants/src/user.ts"),
};
modules["@plane/types"] = load("packages/types/src/project/projects.ts");
modules["./datetime"] = load("packages/utils/src/datetime.ts");
modules["./filter"] = load("packages/utils/src/filter.ts");
modules["@plane/utils"] = load("packages/utils/src/page.ts");
const dir = "apps/web/store/pages/";
modules["@/services/page"] = {
  ProjectPageService: class {
    async update() {
      throw new Error("Unexpected service call");
    }
  },
};
modules["@/store/pages/extended-base-page"] = load(dir + "extended-base-page.ts");
modules["./page-editor-info"] = load(dir + "page-editor-info.ts");
modules["./base-page"] = load(dir + "base-page.ts");
modules["./project-page"] = load(dir + "project-page.ts");
const { ProjectPage } = modules["./project-page"];
const path = dir + "project-page.store.ts";
const baseline = read(path);
const normalized = baseline
  .replace(
    "let filteredPages = pagesByType.filter(",
    "const search = this.filters.searchQuery.toLowerCase();\n    let filteredPages = pagesByType.filter("
  )
  .replace(".includes(this.filters.searchQuery.toLowerCase())", ".includes(search)");
const shared = normalized
  .replace("  getCurrentProjectPageIdsByTab = computedFn(", "  private getCurrentProjectPagesByTab = computedFn(")
  .replace(
    /    let pagesByType = filterPagesByPageType[^]*?return pages \?\? undefined;/,
    `    return filterPagesByPageType(pageType, Object.values(this.data))
      .filter((page) => page.project_ids?.includes(projectId));
  });

  getCurrentProjectPageIdsByTab = computedFn((pageType: TPageNavigationTabs) => {
    return this.getCurrentProjectPagesByTab(pageType)?.map((page) => page.id) as string[] | undefined;`
  )
  .replace(
    /(  getCurrentProjectFilteredPageIdsByTab = computedFn\(.*\n)[^]*?    const search =/,
    `$1    const pagesByType = this.getCurrentProjectPagesByTab(pageType);
    if (!pagesByType) return undefined;

    const search =`
  )
  .replace("        p.project_ids?.includes(projectId) &&\n", "")
  .replace(
    "get the current project page ids based on the pageType",
    "Share the active tab's rows between the two selectors while they are observed."
  )
  .replace("    // helps to filter pages based on the pageType\n", "")
  .replace(
    "    const pages = (filteredPages.map((page) => page.id) as string[]) || undefined;\n\n    return pages ?? undefined;",
    "    return filteredPages.map((page) => page.id) as string[];"
  );
const names = shared
  .replace(
    "  getCurrentProjectFilteredPageIdsByTab = computedFn(",
    `  private getPageNamesByTab = computedFn((pageType: TPageNavigationTabs) =>
    this.getCurrentProjectPagesByTab(pageType)?.map((page) => ({
      page, name: getPageName(page.name).toLowerCase(),
    }))
  );

  getCurrentProjectFilteredPageIdsByTab = computedFn(`
  )
  .replace(
    "const pagesByType = this.getCurrentProjectPagesByTab(pageType);",
    "const pagesByType = this.getPageNamesByTab(pageType);"
  )
  .replace(
    /    let filteredPages = pagesByType.filter\([^]*?    filteredPages = orderPages/,
    `    let filteredPages = pagesByType
      .filter(({page, name}) => name.includes(search) && shouldFilterPage(page, this.filters.filters))
      .map(({page}) => page);
    filteredPages = orderPages`
  );
assert.equal(new Set([baseline, normalized, shared, names]).size, 4);
assert.equal((shared.match(/filterPagesByPageType\(/g) ?? []).length, 1);
assert.ok(names.includes("name.includes(search)"));
if (process.argv.includes("--emit-shared")) {
  process.stdout.write(shared);
  process.exit(0);
}
if (process.argv.includes("--check-shared")) {
  const rel = path.slice("apps/web/".length);
  const web = process.cwd() + "/apps/web";
  const target = web + "/" + rel;
  const config = ts.readConfigFile(web + "/tsconfig.json", ts.sys.readFile);
  const { options, fileNames } = ts.parseJsonConfigFileContent(config.config, ts.sys, web);
  const host = ts.createCompilerHost(options);
  const original = host.readFile.bind(host);
  host.readFile = (file) => (file === target ? shared : original(file));
  const program = ts.createProgram(fileNames, options, host);
  const src = program.getSourceFile(target);
  assert.equal(src.text, shared);
  const diagnostics = [...program.getSyntacticDiagnostics(src), ...program.getSemanticDiagnostics(src)];
  if (diagnostics.length) throw Error(ts.formatDiagnosticsWithColorAndContext(diagnostics, host));
  console.log("Shared selector overlay passed store-file TypeScript checks");
  process.exit(0);
}
const definitions = Object.entries({ baseline, normalized, shared, names }).map(([name, code]) => ({
  name,
  Store: load(path, code).ProjectPageStore,
}));

function row(i) {
  // Keep row self-contained for the in-browser fixture.
  // oxlint-disable-next-line unicorn/consistent-function-scoping
  const day = (d) => "2025-05-" + String((d % 28) + 1).padStart(2, "0") + "T00:00:00Z";
  return {
    id: "page-" + i,
    name:
      i % 19 === 18
        ? undefined
        : i % 13 === 12
          ? "  "
          : ["Plan", "Support", "Étude", "Planning", "Notes"][i % 5] + " " + i,
    owned_by: "user-" + (i % 4),
    project_ids: i % 11 === 10 ? ["two", "one"] : i % 4 === 3 ? ["two"] : ["one"],
    access: i % 5 === 4 ? 1 : 0,
    is_favorite: i % 3 === 1,
    archived_at: i % 7 === 6 ? day(i) : undefined,
    created_at: day(i),
    updated_at: day(13 * i),
  };
}
function instantiate({ name, Store }, n) {
  const root = { router: observable({ projectId: "one", workspaceSlug: "test" }) };
  const store = new Store(root);
  const tab = observable.box("public");
  const pages = Array.from({ length: n }, (_, i) => new ProjectPage(root, row(i)));
  runInAction(() => {
    store.data = Object.fromEntries(pages.map((p) => [p.id, p]));
  });
  let output, stop;
  const observe = () => {
    stop = autorun(() => {
      output = [store.getCurrentProjectPageIdsByTab(tab.get()), store.getCurrentProjectFilteredPageIdsByTab(tab.get())];
    });
  };
  return {
    name,
    root,
    store,
    tab,
    pages,
    observe,
    unobserve: () => stop(),
    read: () => output,
    dispose() {
      stop();
      pages.forEach((page) => page.cleanup());
    },
  };
}
const queries = ["p", "Pl", "pLa", "PLAN", "planning", "É", "uNtItLeD", " ", "NO-MATCH", ""];
let assertions = 0;
function compare(runs) {
  for (const it of runs.slice(1)) {
    assert.deepEqual(it.read(), runs[0].read(), it.name + " differs");
    assertions++;
  }
}
function check() {
  const runs = definitions.map((d) => instantiate(d, 100));
  runs.forEach((it) => it.observe());
  const action = (change) => {
    for (const it of runs) runInAction(() => change(it));
    compare(runs);
  };
  compare(runs);
  for (const tab of ["public", "private", "archived"]) {
    action((it) => it.tab.set(tab));
    for (const projectId of ["one", "two", undefined, "one"]) {
      action((it) => {
        it.root.router.projectId = projectId;
      });
      for (const sortKey of ["name", "updated_at", "created_at"]) {
        for (const sortBy of ["asc", "desc"]) {
          action((it) => {
            Object.assign(it.store.filters, { sortBy, sortKey });
          });
          for (const filters of [
            undefined,
            { created_by: ["user-1", "user-2"] },
            { favorites: true },
            { created_at: ["2025-05-07;after"] },
          ]) {
            action((it) => it.store.updateFilters("filters", filters));
            for (const query of queries) action((it) => it.store.updateFilters("searchQuery", query));
          }
        }
      }
    }
  }
  action((it) => {
    it.tab.set("public");
    it.store.updateFilters("filters", undefined);
  });
  action((it) => {
    it.pages[0].archived_at = "2025-01-01";
  });
  action((it) => {
    it.pages[0].archived_at = undefined;
  });
  action((it) => {
    it.pages[0].access = 1;
  });
  action((it) => {
    it.pages[0].access = 0;
  });
  action((it) => {
    it.pages[0].project_ids.splice(0, 1, "two");
  });
  action((it) => {
    it.pages[0].project_ids.push("one");
  });
  action((it) => {
    it.pages[0].cleanup();
    it.pages[0].name = "Übung";
  });
  action((it) => it.store.updateFilters("searchQuery", "üb"));
  assert.deepEqual(runs[0].read()[1], ["page-0"]);
  action((it) => {
    delete it.store.data["page-0"];
  });
  action((it) => {
    it.store.data["page-0"] = it.pages[0];
  });
  action((it) => {
    const replacement = new ProjectPage(it.root, row(0));
    it.pages.push(replacement);
    it.store.data["page-0"] = replacement;
  });
  assert.deepEqual(runs[0].read()[1], []);
  runs.forEach((it) => it.dispose());
}
check();
console.log("Correctness comparisons before timing:", assertions);
const summarize = (xs) => {
  const sorted = xs.toSorted((a, b) => a - b);
  const q = (p) => Number(sorted[Math.ceil(p * sorted.length) - 1].toFixed(4));
  return { median_ms: q(0.5), p95_ms: q(0.95), samples: xs.length };
};
for (const n of [10, 100, 1000, 5000]) {
  const runs = definitions.map((d) => instantiate(d, n));
  const measure = (task, reps, warmups, perform, after) => {
    const timings = Object.fromEntries(runs.map((r) => [r.name, []]));
    for (let round = 0; round < reps + warmups; round++) {
      for (let i = 0; i < runs.length; i++) {
        const run = runs[(round + i) % runs.length];
        const start = performance.now();
        perform(run, round);
        const dt = performance.now() - start;
        if (round >= warmups) timings[run.name].push(dt);
      }
      compare(runs);
      for (const it of runs) after?.(it);
    }
    console.log(
      JSON.stringify({ n, task, warmups, ...Object.fromEntries(runs.map((r) => [r.name, summarize(timings[r.name])])) })
    );
  };
  measure(
    "observe",
    24,
    8,
    (it) => it.observe(),
    (it) => it.unobserve()
  );
  runs.forEach((it) => it.observe());
  measure("search", 100, 20, (it, round) => it.store.updateFilters("searchQuery", queries[round % queries.length]));
  measure("membership", 40, 8, (it) =>
    runInAction(() => {
      it.pages[0].access = 1 - it.pages[0].access;
    })
  );
  runs.forEach((it) => it.dispose());
}
console.log("All comparisons passed:", assertions);
