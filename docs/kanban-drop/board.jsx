// Copyright (c) 2023-present Plane Software, Inc. and contributors
// SPDX-License-Identifier: AGPL-3.0-only
// See the LICENSE file for details.
import { useRef, useLayoutEffect, useState } from "react";
import { BaseIssuesStore } from "@/store/issue/helpers/base-issues.store";
import { runInAction } from "mobx";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { KanBan } from "@/components/issues/issue-layouts/kanban/default";
import { useGroupIssuesDragNDrop } from "@/hooks/use-group-dragndrop";
import { ISSUE_ORDER_BY_OPTIONS } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
const states = window.states;
const names = [
  "Check keyboard shortcuts",
  "Update the color palette",
  "Review the mobile layout",
  "Polish the sign-in page",
  "Write release notes",
  "Prototype the search field",
  "Test the export flow",
];
const root = createRoot(document.getElementById("board"));
const log = (window.log = []);
const notes = (window.notes = []);
const marker = document.createElement("span");
marker.style =
  "position:fixed;width:16px;height:16px;border-radius:50%;border:2px solid white;box-shadow:0 0 0 1px #89321155,0 1px 3px #4A181644;transform:translate(-50%,-50%);pointer-events:none;z-index:9999;background:#ea580c";
marker.hidden = true;
document.body.appendChild(marker);
document.addEventListener(
  "dragover",
  (e) => {
    marker.hidden = false;
    marker.style.left = e.clientX + "px";
    marker.style.top = e.clientY + "px";
  },
  { capture: true }
);
document.addEventListener(
  "dragend",
  () => {
    marker.hidden = true;
  },
  { capture: true }
);
document.addEventListener(
  "dragstart",
  (e) => {
    window.started = e.isTrusted;
  },
  { capture: true }
);
window.addEventListener(
  "drop",
  (e) => {
    if (e.isTrusted) window.drop = performance.now();
  },
  { capture: true }
);
let items;
function Board({ order, readOnly, disabled, silent, sub, twin }) {
  const ref = useRef(null);
  const { t } = useTranslation();
  const [rev, update] = useState(0);
  const columns = {};
  const byId = (id) => items[id];
  const lanes = twin ? ["high", "low"] : [sub ? "high" : "null"];
  const [store] = useState(
    () =>
      new BaseIssuesStore(
        { issues: { getIssuesByIds: (ids) => ids.map(byId) } },
        {
          issueFilters: {
            displayFilters: {
              layout: "kanban",
              group_by: "state",
              sub_group_by: sub ? "priority" : null,
              order_by: order,
            },
          },
        }
      )
  );
  const { getIssueIds } = store;
  useLayoutEffect(() => {
    if (rev) window.layout = performance.now() - window.drop;
  }, [rev]);
  for (const state of states) {
    const ids = store.issuesSortWithOrderBy(
      Object.keys(items).filter((id) => byId(id).state_id === state.id),
      order
    );
    columns[state.id] = sub
      ? Object.fromEntries(lanes.map((lane) => [lane, ids.filter((id) => byId(id).priority === lane)]))
      : ids;
  }
  runInAction(() => {
    store.groupedIssueIds = columns;
  });
  const updateIssue = async (_project, id, data) => {
    log.push({ id, data });
    items = { ...items, [id]: { ...items[id], ...data } };
    update(rev + 1);
  };
  const getGroupIssueCount = (id, lane) => getIssueIds(id, lane)?.length ?? 0;
  window.hooks = {
    issue: { getIssueById: byId },
    issues: {
      getIssueIds,
      getGroupIssueCount,
      getIssueLoader: () => false,
      getPaginationData: () => ({ nextPageResults: false }),
    },
    getIsIssuePeeked: () => false,
    updateIssue,
    disabled,
  };
  const handleOnDrop = useGroupIssuesDragNDrop("project", order, "state", sub ? "priority" : null);
  return (
    <div ref={ref} className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b border-subtle-1 px-5 py-3 text-body-sm-medium">
        <span>Work items</span>
        <span className="text-tertiary">/</span>
        <span>Board</span>
        <span className="ml-auto text-secondary">Order by</span>
        <span className="rounded-md border border-subtle-1 px-2 py-1">
          {t(ISSUE_ORDER_BY_OPTIONS.find((x) => x.key === order).titleTranslationKey)}
        </span>
      </div>
      {lanes.map((lane) => (
        <KanBan
          key={lane}
          orderBy={order}
          group_by="state"
          sub_group_by={sub ? "priority" : null}
          sub_group_id={lane}
          issuesMap={items}
          groupedIssueIds={columns}
          getGroupIssueCount={(id) => getGroupIssueCount(id, lane)}
          canEditProperties={() => !readOnly}
          updateIssue={updateIssue}
          quickActions={() => null}
          displayProperties={{ key: true }}
          isDropDisabled={disabled}
          dropErrorMessage={disabled && !silent ? "Move blocked" : undefined}
          scrollableContainerRef={ref}
          handleOnDrop={handleOnDrop}
          collapsedGroups={{ group_by: [], sub_group_by: [] }}
          handleCollapsedGroups={() => {}}
          loadMoreIssues={() => {}}
          disableIssueCreation
        />
      ))}
    </div>
  );
}
let run = 0;
window.setup = (opts) => {
  const n = 3;
  document.documentElement.dataset.theme = opts.theme || "light";
  items = Object.fromEntries(
    Array.from({ length: n + 4 }, (_, i) => {
      const id = String(i + 1),
        state_id = i < n || (opts.within && i < n + 2) ? "todo" : i < n + 2 ? "doing" : "done";
      return [
        id,
        {
          id,
          state_id,
          priority: opts.twin && i >= n && i < n + 2 ? "low" : "high",
          name:
            opts.long && i === 1
              ? "Update the color palette for all work item states in dark and high contrast themes"
              : names[i],
          sort_order: 65535 * (i + 1),
          created_at: new Date(2025, 0, 30 - i).toISOString(),
          sequence_id: 51 - i,
          project_id: "p",
        },
      ];
    })
  );
  log.length = 0;
  notes.length = 0;
  window.started = false;
  window.drop = undefined;
  window.layout = null;
  marker.hidden = true;
  flushSync(() => root.render(<Board key={++run} {...opts} />));
};
window.read = () => ({
  rows: states.map((s) =>
    Array.from(document.querySelectorAll('[id^="' + s.id + '__"] [id^="issue-"]'), (e) => Number(e.id.split("-")[1]))
  ),
  writes: log,
  notes,
  started: window.started,
  drop: !!window.drop,
  layout: window.layout,
  overlay: document.querySelector("[id^=todo__] > div.absolute:not(.hidden)")?.innerText?.trim()?.slice(0, 120),
  indicators: Array.from(document.getElementsByClassName("bg-accent-primary"), (e) => e.getBoundingClientRect().top),
  pointer: marker.hidden ? null : parseFloat(marker.style.top),
  tops: Array.from(document.querySelectorAll('[id^="issue-"] a'), (e) => e.getBoundingClientRect().top),
});
