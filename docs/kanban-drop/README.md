# Dropping a work item in its own board column

Reproduction on [Plane preview at 221acb4](https://github.com/makeplane/plane/commit/221acb411d57bb108a92b4c5c4dc672d6bc2d812). Chrome 159, React 19.2.8, Atlaskit Pragmatic Drag and Drop 1.7.4 and hitbox 1.1.0.

On a project board, group by State and select Manual under Display → Order by. Put three cards in Todo. Drag the first one over the bottom half of the second. The blue line appears above the second one. Drop there and the visible order stays the same.

| Drop from A, B, C                       | Observed                 | Desired                      |
| --------------------------------------- | ------------------------ | ---------------------------- |
| A on the lower half of B                | A, B, C                  | B, A, C                      |
| A on the lower half of C                | B, A, C                  | B, C, A                      |
| C in the gap after A                    | A, B, C                  | A, C, B                      |
| A back onto A                           | B, C, A                  | A, B, C without an update    |
| C back in Todo, ordered by Last created | Same order, sends rank 0 | Same order without an update |

| Pointer in the lower half of the second card                                             | After release                                                |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| ![Line above the card despite a pointer near its bottom](before-adjacent-down-hover.png) | ![First card still at the top](before-adjacent-down-end.png) |

## Reproduce in isolation

From a Plane checkout with the pinned commit and a frozen pnpm install, use Node 22.22.0. Export this directory into an empty directory and set K to that absolute path. The default Chrome executable is /usr/bin/google-chrome. Set CHROME_BIN to override it.

```sh
LABEL=rerun node "$K/kanban.mjs" > "$K/rerun.jsonl"
REF=working LABEL=local node "$K/kanban.mjs" > "$K/local.jsonl"
```

[The driver](kanban.mjs) bundles repository code and uses Playwright mouse input in a fresh offline browser. [The fixture](board.jsx) mounts Plane's Kanban components, group drag hook and store ordering with synthetic cards. The top bar and orange pointer marker are part of the fixture. It substitutes the application shell, services, store bindings, property menus, workflow and translations. The update callback records the arguments and re-renders from the supplied values. This tests the proposed update and the displayed order. It does not test the database or network.

[The baseline log](before.jsonl) records 23 cases. In the first column 1, 2 and 3 stand for WEB-51, WEB-50 and WEB-49. Times are single samples from drop to a React layout effect and exclude paint. A write is a call to the update callback.
