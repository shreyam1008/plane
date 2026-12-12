// Copyright (c) 2023-present Plane Software, Inc. and contributors
// SPDX-License-Identifier: AGPL-3.0-only
// See the LICENSE file for details.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const web = process.cwd() + "/apps/web";
const ts = createRequire(web + "/package.json")("typescript");
const file = web + "/store/pages/project-page.store.test.ts";
const src = readFileSync(new URL("project-page.store.test.ts", import.meta.url), "utf8");
const config = ts.readConfigFile(web + "/tsconfig.json", ts.sys.readFile);
const { options, fileNames } = ts.parseJsonConfigFileContent(config.config, ts.sys, web);
const host = ts.createCompilerHost(options);
const original = host.readFile.bind(host);
host.readFile = (path) => (path === file ? src : original(path));
const program = ts.createProgram([...fileNames, file], options, host);
const unit = program.getSourceFile(file);
if (!unit) throw Error("test absent");
const diag = [...program.getSyntacticDiagnostics(unit), ...program.getSemanticDiagnostics(unit)];
if (diag.length) throw Error(ts.formatDiagnosticsWithColorAndContext(diag, host));
console.log("Test overlay passed web TypeScript checks");
