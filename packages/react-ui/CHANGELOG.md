# @rwp/react-ui

## 1.36.18

### Patch Changes

- Keep table editors focused while typing. Cell edits require an explicit `onCommit()` in `onRowsUpdate`. Losing focus no longer commits a value.
- Replace local data on successful reload or page change and preserve drafts on failed reloads. Grouped tables disable reload and pagination.
- Preserve grouped edits, additions and deletions across collapse and expansion. Keep detail panels attached to their records when rows move.
- Report column resizing through `onColumnResize` only. `onChangeColumn` handles ordering and visibility.

## 1.36.17

### Patch Changes

- Fix editable table state when cells lose focus or data is refreshed, including grouped rows.
- Add column resize callbacks and expose the current column configuration through the table handle.
- Update Ant Design and fast-ui compatibility, and pin dependencies for reproducible library builds.
