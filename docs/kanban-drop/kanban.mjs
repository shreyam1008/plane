// Copyright (c) 2023-present Plane Software, Inc. and contributors
// SPDX-License-Identifier: AGPL-3.0-only
// See the LICENSE file for details.
// Run from the Plane repository root with frozen dependencies. No external requests.
// Each pointer path, drag and measurement must finish before the next one uses the same page.
/* oxlint-disable no-await-in-loop */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = process.cwd();
const req = createRequire(root + "/apps/web/package.json");
const dep = (pkg, name = pkg) => req(root + "/node_modules/.pnpm/" + pkg + "/node_modules/" + name);
const { chromium } = dep("playwright-core@1.65.0", "playwright-core");
const { build } = dep("esbuild@0.28.1", "esbuild");
const { compile } = dep("@tailwindcss+node@4.2.4", "@tailwindcss/node/dist/index.js");
const { Scanner } = dep("@tailwindcss+oxide@4.2.4", "@tailwindcss/oxide");
const here = fileURLToPath(new URL(".", import.meta.url));
const ref = process.env.REF || "221acb411d57bb108a92b4c5c4dc672d6bc2d812";
const web = root + "/apps/web/";
const source = (name) =>
  ref === "working"
    ? readFileSync(name, "utf8")
    : execFileSync("git", ["show", ref + ":" + name], { encoding: "utf8" });
const entry = readFileSync(here + "board.jsx", "utf8");
const aliases = {
  "next/navigation": "export const useParams=()=>({workspaceSlug:'sample',projectId:'p'})",
  "@plane/utils":
    "export {cn} from './packages/utils/src/common'; export const convertToISODateString=s=>s, checkDateCriteria=()=>false, parseDateFilter=()=>null; export const generateWorkItemLink=({issueId})=>'#'+issueId; export const getFileURL=()=>'', renderFormattedDate=()=>''",
  "@plane/constants":
    "export * from './packages/constants/src/issue/common'; export * from './packages/constants/src/icon'; export const STATE_GROUPS={},EIssueFilterType={}",
  "@plane/types":
    "export const EIssueLayoutTypes={KANBAN:'kanban'},EIssueServiceType={ISSUES:'issues',EPICS:'epics'},EIssuesStoreType={PROJECT:'project'}",
  "@plane/blocks/layout":
    "export * from './packages/blocks/src/layout/content-wrapper/content-wrapper'; export * from './packages/blocks/src/layout/control-link/control-link'",
  "@plane/blocks/common": "export * from './packages/blocks/src/common/drop-indicator'",
  "@plane/blocks/icons":
    "export * from './packages/blocks/src/icons/state/state-group-icon'; export const PriorityIcon=()=>null,CycleGroupIcon=()=>null",
  "@plane/blocks/emoji-icon-picker": "export const Logo=()=>null",
  "@plane/blocks/toast": "export const setToast=note=>window.notes.push(note)",
  "@plane/i18n": `import common from "./packages/i18n/src/locales/en/common.json";import issue from "./packages/i18n/src/locales/en/work-item.json";
    const data={...common,...issue}; export const useTranslation=()=>({t:(k,args)=>String(k.split('.').reduce((v,p)=>v?.[p],data)??k).replace('{entity}',args?.entity)})`,
  "@plane/hooks": "export const useOutsideClickDetector=()=>{}",
  "@/lib/store-context": `export const store={state:{projectStates:window.states=[{id:'todo',name:'Todo',group:'unstarted'},{id:'doing',name:'In progress',group:'started',order:50},{id:'done',name:'Done',group:'completed'}]}}`,
  "@/services/issue": "export class IssueService{}; export class IssueArchiveService{}",
  "@/services/cycle.service": "export class CycleService{}",
  "@/services/module.service": "export class ModuleService{}",
  "@/store/issue/issue-details/sub_issues_filter.store": "export const DEFAULT_DISPLAY_PROPERTIES={}",
  "@/components/issues/issue-layouts/spreadsheet/columns": [
    "Assignee",
    "Attachment",
    "CreatedOn",
    "DueDate",
    "Estimate",
    "Label",
    "Module",
    "Cycle",
    "Link",
    "Priority",
    "StartDate",
    "State",
    "SubIssue",
    "UpdatedOn",
  ]
    .map((k) => "export const Spreadsheet" + k + "Column=()=>null")
    .join(";"),
  "@/components/core/modals/existing-issues-list-modal": "export const ExistingIssuesListModal=()=>null",
  "@/components/issues/issue-modal/modal": "export const CreateUpdateIssueModal=()=>null",
  "@/components/epic-modal": "export const CreateUpdateEpicModal=()=>null",
  "@/components/ui/loader/layouts/kanban-layout-loader":
    "export const KanbanColumnLoader=()=>null,KanbanIssueBlockLoader=()=>null",
  "@/hooks/use-issue-layout-store": "export const useIssueStoreType=()=> 'project',useIssuesStore=()=>window.hooks",
  "@/components/workflow":
    "export const useWorkFlowFDragNDrop=()=>({handleWorkFlowState:()=>{},isWorkflowDropDisabled:false,getIsWorkflowWorkItemCreationDisabled:()=>false})",
  "@/hooks/store/use-kanban-view":
    "export const useKanbanView=()=>({setIsDragging:()=>{},getCanUserDragDrop:()=>true})",
  "@/hooks/store/use-project-state": "export const useProjectState=()=>({projectStates:window.states})",
  "@/hooks/store/use-project": "export const useProject=()=>({getProjectIdentifierById:()=> 'WEB'})",
  "@/hooks/use-platform-os": "export const usePlatformOS=()=>({isMobile:false})",
  "@/hooks/use-issue-peek-overview-redirection": "export default ()=>({handleRedirection:()=>{}})",
  "@/hooks/store/use-issue-detail": "export const useIssueDetail=()=>window.hooks",
  "./store/use-issues": "export const useIssues=()=>window.hooks",
  "./use-issues-actions": "export const useIssuesActions=()=>window.hooks",
  "../quick-add": "export const KanbanQuickAddIssueButton=()=>null,QuickAddIssueRoot=()=>null",
  "../properties/all-properties": "export const IssueProperties=()=>null",
};
aliases["./store/use-issue-detail"] = aliases["@/hooks/store/use-issue-detail"];
const sources = new Map();
const bundle = await build({
  bundle: true,
  target: "chrome130",
  platform: "browser",
  jsx: "automatic",
  write: false,
  minify: true,
  stdin: { contents: entry, loader: "jsx", resolveDir: web },
  define: { "process.env.NODE_ENV": '"production"' },
  nodePaths: [web + "node_modules"],
  logLevel: "warning",
  plugins: [
    {
      name: "plane",
      setup(b) {
        b.onResolve({ filter: /.*/ }, (a) => {
          if (Object.hasOwn(aliases, a.path)) return { path: a.path, namespace: "shim" };
          if (a.path.startsWith("@/")) return b.resolve("./" + a.path.slice(2), { resolveDir: web, kind: a.kind });
        });
        b.onLoad({ filter: /.*/, namespace: "shim" }, (a) => ({
          contents: aliases[a.path],
          loader: "ts",
          resolveDir: root,
        }));
        b.onLoad({ filter: /\.(tsx?|json)$/ }, (a) => {
          if (!a.path.startsWith(root + "/") || a.path.includes("/node_modules/")) return;
          const path = a.path.slice(root.length + 1);
          const contents = source(path);
          sources.set(path, contents);
          return { contents, loader: path.split(".").at(-1) };
        });
      },
    },
  ],
});
const tw = await compile(source("packages/tailwind-config/index.css"), {
  base: root + "/packages/tailwind-config",
  onDependency: () => {},
});
const scanner = new Scanner({ sources: [] });
const candidates = scanner.scanFiles([entry, ...sources.values()].map((content) => ({ content, extension: "tsx" })));
const css = tw.build(candidates);
const font = readFileSync(
  root +
    "/node_modules/.pnpm/@fontsource-variable+inter@5.2.8/node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"
).toString("base64");
const html =
  '<!doctype html><html data-theme="light"><head><style>' +
  css +
  "\n@font-face{font-family:Inter; font-weight:100 900;src:url(data:font/woff2;base64," +
  font +
  ')} #board{height:100vh;font-family:Inter,sans-serif;}</style></head><body><div id="board"></div></body></html>';
const js = bundle.outputFiles[0].text;
const check = ({ from, edge, expected, opts }, result) => {
  const [todo, doing = "45"] = expected.split("/");
  const changed = todo !== "123";
  const issues = [];
  if (result.rows.join("/") !== [todo, doing, "67"].join("/")) issues.push("order");
  if (result.writes !== Number(changed)) issues.push("write count");
  if (changed && result.payload) {
    if (
      result.payload.id !== String(from) ||
      result.payload.project_id !== "p" ||
      result.payload.priority !== (opts.twin ? "low" : undefined) ||
      result.payload.state_id !== (doing && doing !== "45" ? "doing" : undefined)
    )
      issues.push("payload");
    if (!opts.order && !Number.isFinite(result.payload.sort_order)) issues.push("sort_order");
  }
  if (
    changed &&
    !opts.order &&
    !opts.fast &&
    edge !== "tail" &&
    result.edgeShown !== (["top", "padding", "above"].includes(edge) ? "top" : "bottom")
  )
    issues.push("indicator");
  if (!changed && !opts.cancel && result.edgeShown) issues.push("unexpected indicator");
  if (opts.via && result.via.join("/") !== [...opts.via, edge].join("/")) issues.push("switch");
  if (opts.sweep && (result.lines.includes(null) || new Set(result.lines).size !== 1)) issues.push("gap line");
  if (result.warn !== Number(Boolean(opts.readOnly || (opts.disabled && !opts.silent)))) issues.push("warning");
  if (!opts.order && result.shift !== 0) issues.push("shift");
  return issues;
};
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
  headless: true,
});
try {
  const context = await browser.newContext({
    offline: true,
    viewport: { width: 1072, height: 438 },
    deviceScaleFactor: 1.5,
  });
  const errors = [];
  const page = await context.newPage();
  await page.route("**/*", (r) => r.abort());
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error("Error", e.message, e.stack?.slice(0, 240));
  });
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text().slice(0, 180));
  });
  await page.setContent(html);
  await page.addScriptTag({ content: js });
  console.log(
    JSON.stringify({
      ref,
      chrome: browser.version(),
      react: req("react").version,
      sources: sources.size,
      classes: candidates.length,
    })
  );
  const prefix = process.env.LABEL || "before";
  assert.match(prefix, /^[\w-]+$/);
  const shot = (name) => page.screenshot({ path: here + prefix + "-" + name + ".png" });
  const read = () => page.evaluate(() => window.read());
  const frame = () =>
    page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  const setup = async (opts = {}) => {
    if (opts.twin && page.viewportSize().height !== 760) await page.setViewportSize({ width: 1072, height: 760 });
    await page.mouse.move(30, 20);
    await page.evaluate((o) => window.setup(o), { order: "sort_order", ...opts });
    await page.evaluate(() => document.fonts.ready);
    await frame();
  };
  const drag = async (from, to, edge, opts = {}, screenshot) => {
    const a = await page.locator("#issue-" + from + " a").boundingBox();
    const b = await page.locator("#issue-" + to + " a").boundingBox();
    const start = await read();
    assert.deepEqual(
      start.rows,
      opts.within
        ? [[1, 2, 3, 4, 5], [], [6, 7]]
        : [
            [1, 2, 3],
            [4, 5],
            [6, 7],
          ]
    );
    const x = b.x + b.width * 0.78;
    const traces = [];
    const shifts = [];
    const lines = [];
    const positions = {
      top: b.y + b.height * 0.2,
      bottom: b.y + b.height * 0.8,
      self: b.y + b.height * 0.55,
      tail: b.y + b.height + 25,
      padding: b.y - 4,
      above: b.y + b.height * 0.48,
      below: b.y + b.height * 0.52,
    };
    const move = async (position) => {
      const y = positions[position] ?? b.y + b.height + position;
      await page.mouse.move(x, y, { steps: opts.fast ? 1 : 7 });
      await page.mouse.move(x + 1, y);
      if (!opts.fast) await frame();
      const hover = await read();
      lines.push(hover.indicators.length === 1 ? hover.indicators[0] : null);
      traces.push(
        hover.indicators
          .map((v) => (Math.abs(v - b.y) <= 12 ? "top" : Math.abs(v - b.y - b.height) <= 12 ? "bottom" : "other"))
          .join(",")
      );
      shifts.push(Math.max(...start.tops.map((top, i) => Math.abs(top - hover.tops[i]))));
      return hover;
    };
    await page.mouse.move(a.x + a.width * 0.6, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + a.width * 0.6 + 20, a.y + a.height / 2 + (a.y > b.y ? -10 : 10), {
      steps: 3,
    });
    if (opts.returnToSource) await move(50);
    if (opts.sweep) for (let i = -1; i < edge; i++) await move(i);
    for (const position of opts.via || []) await move(position);
    const hover = await move(edge);
    if (screenshot) {
      await page.waitForTimeout(160);
      await shot(screenshot + "-hover");
    }
    if (opts.cancel) await page.keyboard.press("Escape");
    await page.mouse.up();
    await page.mouse.move(30, 20);
    await frame();
    const result = await read();
    if (screenshot) {
      await page.waitForTimeout(310);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(200);
      await shot(screenshot + "-end");
    }
    assert(result.started, "missing trusted dragstart");
    if (result.writes.length) assert(result.drop, "missing trusted drop");
    assert.equal(result.indicators.length, 0, "indicator remained after drop");
    return {
      edgeShown: traces.at(-1),
      via: opts.via && traces,
      lines: opts.sweep && lines,
      shift: Math.max(...shifts),
      pointer: hover.pointer !== null ? Math.round(((hover.pointer - b.y) / b.height) * 100) : null,
      warn: result.notes.length,
      overlay: hover.overlay,
      rows: result.rows.map((r) => r.join("")),
      writes: result.writes.length,
      payload: result.writes.at(0)?.data,
      layout_ms: result.layout == null ? null : +result.layout.toFixed(2),
    };
  };
  // Literal expected DOM orders. Changed rows must have exactly one write on the dragged issue.
  const auto = { order: "-created_at" };
  const cases = [
    ["adjacent-down", 1, 2, "bottom", "213"],
    ["last-down", 1, 3, "bottom", "231"],
    ["top-up", 3, 1, "top", "312"],
    ["middle-up", 3, 2, "top", "132"],
    ["middle-down", 1, 3, "top", "213"],
    ["sibling-up", 3, 1, "bottom", "132"],
    ["above-next", 1, 2, "top", "123"],
    ["below-previous", 2, 1, "bottom", "123"],
    ["source", 1, 1, "self", "123"],
    ["gap-1", 3, 1, 1, "132"],
    ["gap-4", 3, 1, 4, "132"],
    ["gap-7", 3, 1, 7, "132"],
    ["gap-9", 3, 1, 9, "132"],
    ["last-gap", 1, 3, 5, "231"],
    ["tail", 1, 3, "tail", "231"],
    ["tail-noop", 3, 3, "tail", "123"],
    ["automatic", 3, 1, "top", "123", auto],
    ["cross-auto", 3, 4, "top", "12/345", auto],
    ["cross-top", 3, 4, "top", "12/345"],
    ["cross-bottom", 3, 4, "bottom", "12/435"],
    ["disabled", 3, 1, "top", "123", { disabled: true }],
    ["read-only", 3, 1, "top", "123", { readOnly: true }],
    ["swimlanes", 1, 2, "bottom", "213", { sub: true }],
    ["dark", 1, 2, "bottom", "213", { theme: "dark" }],
    ["long-title", 1, 2, "bottom", "213", { long: true }],
    ["switch", 3, 1, "bottom", "132", { via: ["top", "bottom", "top"] }],
    ["quick", 1, 2, "bottom", "213", { fast: true }],
    ["disabled-silent", 1, 3, "bottom", "123", { disabled: true, silent: true }],
    ["disabled-silent-cross", 3, 4, "top", "123", { disabled: true, silent: true }],
    ["escape", 1, 2, "bottom", "123", { cancel: true }],
    ["escape-cross", 1, 4, "bottom", "123", { cancel: true }],
    ["return", 1, 1, "self", "123", { returnToSource: true }],
    ["above-midpoint", 3, 1, "above", "312"],
    ["below-midpoint", 3, 1, "below", "132"],
    ["first-padding", 3, 1, "padding", "312"],
    ["gap-sweep", 3, 1, 11, "132", { sweep: true }],
    ["cross-swimlane", 3, 4, "bottom", "12/435", { sub: true, twin: true }],
    ["cross-swimlane-same-state", 1, 4, "bottom", "23415/", { sub: true, twin: true, within: true }],
    ["cross-swimlane-auto", 1, 4, "top", "23145/", { sub: true, twin: true, within: true, ...auto }],
  ];
  const trials = Number(process.env.TRIALS || 0);
  const failures = [];
  if (!trials) {
    for (const [name, from, to, edge, expected, opts = {}] of cases) {
      await setup(opts);
      if (name === "adjacent-down") await shot("initial");
      const result = await drag(
        from,
        to,
        edge,
        opts,
        ["adjacent-down", "last-down", "automatic", "dark"].includes(name) && name
      );
      const issues = check({ from, edge, expected, opts }, result);
      if (issues.length) failures.push(name);
      console.log(JSON.stringify({ name, from, to, edge, expected, ...result, issues }));
    }
    console.log(JSON.stringify({ total: cases.length, passed: cases.length - failures.length, failures }));
  } else {
    // Warm up both directions before recording the drop event to React commit.
    assert(Number.isInteger(trials) && trials > 0);
    for (const [name, from, to, edge, expected, opts = {}] of cases.filter((c) =>
      ["adjacent-down", "top-up", "switch"].includes(c[0])
    )) {
      const records = [];
      for (let i = -5; i < trials; i++) {
        await setup(opts);
        const result = await drag(from, to, edge, opts);
        if (i >= 0) records.push({ ...result, issues: check({ from, edge, expected, opts }, result) });
      }
      const times = records
        .map((r) => r.layout_ms)
        .filter((t) => t != null)
        .toSorted((a, b) => a - b);
      const quantile = (q) => times[Math.ceil(q * times.length) - 1] ?? null;
      const passed = records.filter((r) => !r.issues.length).length;
      if (passed !== trials) failures.push(name);
      console.log(
        JSON.stringify({
          name,
          trials,
          passed,
          max_shift_px: Math.max(...records.map((r) => r.shift)),
          commits: times.length,
          p50_ms: quantile(0.5),
          p95_ms: quantile(0.95),
        })
      );
    }
  }
  assert.deepEqual(errors, []);
  if (process.argv.includes("--verify")) assert.deepEqual(failures, []);
} finally {
  await browser.close();
}
