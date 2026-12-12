// Copyright (c) 2023-present Plane Software, Inc. and contributors
// SPDX-License-Identifier: AGPL-3.0-only
// See the LICENSE file for details.
// Run from the Plane repository root with frozen dependencies. No external requests.
// Move the single browser pointer and capture its successive positions in order.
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
  const read = () => page.evaluate(() => window.read());
  const frame = () =>
    page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  const setup = async (opts = {}) => {
    await page.mouse.move(30, 20);
    await page.evaluate((o) => window.setup(o), { order: "sort_order", ...opts });
    await page.evaluate(() => document.fonts.ready);
    await frame();
  };
  await setup();
  assert(["baseline", "candidate"].includes(prefix));
  const stamp = prefix === "baseline" ? "Before" : "After";
  await page.evaluate((header) => {
    const bar = document.querySelector("#board > div > div:first-child");
    bar.style.width = "368px";
    bar.lastElementChild.previousElementSibling.remove();
    bar.firstElementChild.textContent = header;
    bar.firstElementChild.nextElementSibling.nextElementSibling.textContent = "Kanban";
  }, stamp);
  const a = await page.locator("#issue-1 a").boundingBox();
  const b = await page.locator("#issue-2 a").boundingBox();
  const frames = [];
  const snap = async (repeats = 1) => {
    const shot = await page.screenshot({ clip: { x: 0, y: 0, width: 368, height: 438 } });
    for (let i = 0; i < repeats; i++) frames.push(shot);
  };
  await snap(10);
  await page.mouse.move(a.x + a.width * 0.82, a.y + a.height * 0.35);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width * 0.83, a.y + a.height * 0.55, { steps: 3 });
  const start = a.y + a.height * 0.55;
  const end = b.y + b.height * 0.8;
  for (let i = 0; i <= 18; i++) {
    const fraction = i / 18;
    const y = start + (end - start) * fraction;
    const x = a.x + a.width * (0.83 + 0.025 * Math.sin(fraction * Math.PI));
    await page.mouse.move(x, y);
    await page.mouse.move(x + 1, y);
    await frame();
    await snap(i === 18 ? 10 : 1);
  }
  await page.mouse.up();
  await page.mouse.move(20, 20);
  await frame();
  for (let i = 0; i < 8; i++) await snap(i === 7 ? 15 : 1);
  const result = await read();
  console.log(JSON.stringify({ writes: result.writes, rows: result.rows, frames: frames.length }));
  const filter =
    "split [a][b];[a] palettegen=max_colors=256:stats_mode=full [p];[b][p] paletteuse=dither=none:diff_mode=rectangle";
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-loglevel",
      "error",
      "-f",
      "image2pipe",
      "-framerate",
      "15",
      "-vcodec",
      "png",
      "-i",
      "-",
      "-filter_complex",
      filter,
      "-loop",
      "0",
      here + prefix + ".gif",
    ],
    { input: Buffer.concat(frames) }
  );
} finally {
  await browser.close();
}
