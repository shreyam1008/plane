// Copyright (c) 2023-present Plane Software, Inc. and contributors
// SPDX-License-Identifier: AGPL-3.0-only
// See the LICENSE file for details.
import React, { useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { autorun, observable, runInAction } from "mobx";
import { observer } from "mobx-react";
import { ProjectPageStore as Baseline } from "baseline";
import { ProjectPageStore as Shared } from "shared";
import { ProjectPageStore as Names } from "names";
import { ProjectPage } from "@/store/pages/project-page";
import { StoreContext } from "@/lib/store-context";
import { PagesListRoot } from "@/components/pages/list/root";
import { PageSearchInput } from "@/components/pages/list/search-input";
import { EPageStoreType } from "@/hooks/store";
const Stores = { baseline: Baseline, shared: Shared, names: Names };
let store, ctx, rows, root, stop, ids, timing, tab, startTime;
const Panel = observer(function Panel() {
  const active = tab.get();
  store.getCurrentProjectPageIdsByTab(active);
  ids = store.getCurrentProjectFilteredPageIdsByTab(active);
  useLayoutEffect(() => {
    timing.commit = performance.now() - startTime;
  });
  return (
    <>
      <PageSearchInput
        searchQuery={store.filters.searchQuery}
        updateSearchQuery={(value) => {
          const start = performance.now();
          store.updateFilters("searchQuery", value);
          timing.store = performance.now() - start;
        }}
      />
      {ids?.length > 0 && <PagesListRoot pageType={active} storeType={EPageStoreType.PROJECT} />}
    </>
  );
});
document.addEventListener(
  "input",
  () => {
    timing = {};
    startTime = performance.now();
  },
  true
);
window.setup = (variant, n, mode) => {
  rows = mode === "rows";
  ctx = { router: observable({ workspaceSlug: "test", projectId: "one" }) };
  store = new Stores[variant](ctx);
  ctx.projectPages = store;
  tab = observable.box("public");
  runInAction(() => {
    store.data = Object.fromEntries(
      Array.from({ length: n }, (_, i) => {
        const page = new ProjectPage(ctx, row(i));
        return [page.id, page];
      })
    );
  });
};
window.start = () => {
  timing = {};
  startTime = performance.now();
  if (rows) {
    root = createRoot(document.getElementById("root"));
    flushSync(() =>
      root.render(
        <StoreContext.Provider value={ctx}>
          <Panel />
        </StoreContext.Provider>
      )
    );
    void document.body.offsetHeight;
  } else
    stop = autorun(() => {
      store.getCurrentProjectPageIdsByTab(tab.get());
      ids = store.getCurrentProjectFilteredPageIdsByTab(tab.get());
    });
  return { count: ids.length, ms: performance.now() - startTime };
};
window.step = (key) => {
  if (rows) {
    if (!Number.isFinite(timing.commit) || !Number.isFinite(timing.store)) throw Error("No React layout effect");
    void document.body.offsetHeight;
    timing.residual = timing.commit - timing.store;
    const shown = Array.from(document.querySelectorAll("a"), (el) => el.getAttribute("href").split("/").at(-1));
    if (shown.join(",") !== ids.join(",")) throw Error("DOM order differs");
  } else {
    const old = store.filters.searchQuery;
    const t = performance.now();
    store.updateFilters("searchQuery", key === "Backspace" ? old.slice(0, -1) : old + key);
    timing = { store: performance.now() - t };
  }
  let hash = 0;
  for (const id of ids) for (const c of id) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) | 0;
  const info = { query: store.filters.searchQuery, count: ids.length, hash, ...timing };
  timing = {};
  return info;
};
window.tabs = () => {
  for (const current of ["private", "archived", "public"]) flushSync(() => runInAction(() => tab.set(current)));
  if (rows) void document.body.offsetHeight;
};
window.end = () => {
  if (rows) root.unmount();
  else stop();
  root = stop = ids = undefined;
};
