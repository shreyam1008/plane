// Copyright (c) 2023-present Plane Software, Inc. and contributors
// SPDX-License-Identifier: AGPL-3.0-only
// See the LICENSE file for details.
// In-memory control for the store file. Run from Plane root with TSX loaded.
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
const file = "apps/web/store/pages/project-page.store.ts";
const target = pathToFileURL(file).href;
const ts = createRequire(process.cwd() + "/apps/web/package.json")("typescript");
const prior = execFileSync("git", ["show", "221acb411d57bb108a92b4c5c4dc672d6bc2d812:" + file], { encoding: "utf8" });
const source = ts.transpileModule(prior, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const hook = `
export async function load(url, context, next) {
  if (url.split("?")[0] === ${JSON.stringify(target)}) {
    console.log("Using upstream store");
    return {shortCircuit:true,source:${JSON.stringify(source)},format:'module'};
  }
  return next(url,context);
}`;
register("data:text/javascript," + encodeURIComponent(hook));
