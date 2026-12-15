import React from 'react';
import { act, cleanup, createEvent, fireEvent, render, waitFor } from '@testing-library/react';
import { Table } from '../src/table';

jest.mock('../src/index', () => {
    const React = require('react');
    return {
        Spin: ({ children }: any) => children,
        Input: React.forwardRef((props: any, ref: any) => (
            <input ref={ref} aria-label="cell editor" value={props.value}
                onChange={event => props.onChange(event.target.value)}
                onBlur={props.onBlur} onKeyDown={props.onKeyDown} />
        )),
        Checkbox: () => null,
    };
});
jest.mock('../src/table/plugin/Tools', () => ({ Tools: () => null }));
jest.mock('antd', () => ({ Pagination: () => null }));
jest.mock('@ant-design/icons', () => ({
    ReloadOutlined: ({ onClick }: any) => <button onClick={onClick}>refresh</button>,
    DownOutlined: ({ onClick }: any) => <button onClick={onClick}>collapse</button>,
    RightOutlined: ({ onClick }: any) => <button onClick={onClick}>expand</button>,
}));

const originalResizeObserver = (window as any).ResizeObserver;
beforeEach(() => {
    (window as any).ResizeObserver = class {
        callback: any;
        constructor(callback: any) { this.callback = callback; }
        observe() { this.callback([{ contentRect: { width: 800, height: 400 } }]); }
        disconnect() {}
    };
});
afterEach(() => { cleanup(); (window as any).ResizeObserver = originalResizeObserver; });

const mount = async (grouped: boolean, overrides: any = {}) => {
    const handle = React.createRef<any>();
    let version = 0;
    const loadData = jest.fn(async () => ({
        total: 2,
        datas: [
            { id: 'a', name: 'Alice', team: 'A', version: ++version },
            { id: 'b', name: 'Bob', team: 'A', version },
        ],
    }));
    const view = render(<Table table={handle} rowKey="id" groupColumn={grouped ? ['team'] : []}
        editorMode={{ type: 'CELL' }} columns={[
            { name: 'id', title: 'ID', width: 100 },
            { name: 'name', title: 'Name', width: 180, editable: true },
            { name: 'version', title: 'Version', width: 100 },
        ]} loadData={loadData} {...overrides} />);
    await waitFor(() => expect(handle.current?.getDataSource().length).toBe(2));
    if (grouped) act(() => handle.current.setExpandedKeys(handle.current.getGroupDatas().map((row: any) => row.$id), ''));
    await waitFor(() => expect(view.getByRole('gridcell', { name: 'Bob', exact: true })).toBeTruthy());
    return { view, handle };
};

const beginEdit = (view: ReturnType<typeof render>, value = 'Alice edited') => {
    fireEvent.doubleClick(view.getByRole('gridcell', { name: 'Alice', exact: true }));
    const input = view.getByRole('textbox', { name: 'cell editor' });
    fireEvent.change(input, { target: { value } });
    return input;
};

test('a grouped ROW save survives a later CELL edit and reopening the group', async () => {
    const handle = React.createRef<any>();
    const columns = [{ name: 'name', title: 'Name', editable: true }];
    const groupColumn = ['team'];
    const loadData = async () => ({
        total: 2, datas: [{ id: 'a', name: 'Alice', team: 'A' }, { id: 'b', name: 'Bob', team: 'A' }],
    });
    const props = { table: handle, columns, groupColumn, loadData, rowKey: 'id' };
    const view = render(<Table {...props} editorMode={{ type: 'ROW', rowId: 'a' }} />);
    await waitFor(() => expect(handle.current?.getGroupDatas()).toHaveLength(1));
    const group = handle.current.getGroupDatas()[0].$id;
    act(() => handle.current.setExpandedKeys([group], group));
    fireEvent.change(view.getByRole('textbox'), { target: { value: 'Alice saved' } });
    const savedValues = handle.current.getRowEditData()[0].value;
    await act(async () => {
        await handle.current.update((row: any) => row.id === 'a' ? { ...row, ...savedValues } : row);
    });

    view.rerender(<Table {...props} editorMode={{ type: 'CELL' }} onRowsUpdate={(_event, commit) => commit()} />);
    fireEvent.doubleClick(view.getByRole('gridcell', { name: 'Bob' }));
    const cellEditor = view.getByRole('textbox');
    fireEvent.change(cellEditor, { target: { value: 'Bob saved' } });
    fireEvent.keyDown(cellEditor, { key: 'Enter' });
    act(() => handle.current.setExpandedKeys([], group));
    act(() => handle.current.setExpandedKeys([group], group));

    expect(view.getAllByRole('gridcell').map(cell => cell.textContent)).toEqual(['Alice saved', 'Bob saved']);
    expect(handle.current.getDataSource().map((row: any) => row.name)).toEqual(['Alice saved', 'Bob saved']);
});

test('grouped additions and deletions survive later cell edits and reopening the group', async () => {
    const columns = [{ name: 'name', title: 'Name', editable: true }];
    const { view, handle } = await mount(true, { columns, onRowsUpdate: (_event: unknown, commit: () => Promise<unknown>) => commit() });
    const group = handle.current.getExpandedKeys()[0];
    const names = () => view.queryAllByRole('gridcell').map(cell => cell.textContent);
    const storedNames = () => handle.current.getDataSource().map((row: any) => row.name);

    act(() => handle.current.add([{ id: 'c', name: 'Carol', team: 'A' }], 2));
    expect(names()).toEqual(['Alice', 'Carol', 'Bob']);
    await act(async () => { await handle.current.del((row: any) => row.id === 'a'); });
    expect(names()).toEqual(['Carol', 'Bob']);

    for (const name of ['Carol', 'Bob']) {
        fireEvent.doubleClick(view.getByRole('gridcell', { name }));
        const editor = view.getByRole('textbox');
        fireEvent.change(editor, { target: { value: `${name} edited` } });
        fireEvent.keyDown(editor, { key: 'Enter' });
    }

    const expected = ['Carol edited', 'Bob edited'];
    expect(names()).toEqual(expected);
    expect(storedNames()).toEqual(expected);
    expect(handle.current.getDataSource()[0].$state).toBe('CREATE');
    act(() => handle.current.setExpandedKeys([], group));
    expect(names()).toEqual([]);
    act(() => handle.current.setExpandedKeys([group], group));
    expect(names()).toEqual(expected);
    expect(storedNames()).toEqual(expected);
});

test.each([false, true])('ROW typing keeps the same input and caret across edits (grouped=%s)', async grouped => {
    const { view, handle } = await mount(grouped, {
        editorMode: { type: 'ROW', rowId: 'a' },
        columns: [
            { name: 'name', title: 'Name', editable: true },
            { name: 'team', title: 'Team', editable: true },
        ],
    });
    const [name, team] = view.getAllByRole('textbox') as HTMLInputElement[];
    name.focus();
    name.setSelectionRange(1, 1);
    for (const key of 'XYZ') {
        const position = name.selectionStart!;
        const value = name.value.slice(0, position) + key + name.value.slice(position);
        // React 17 restores the old controlled value inside fireEvent's act batch, resetting the caret.
        name.dispatchEvent(createEvent.input(name, {
            target: { value, selectionStart: position + 1, selectionEnd: position + 1 },
        }));
        expect(document.activeElement === name).toBe(true);
        expect(name.selectionStart).toBe(position + 1);
        expect(name.selectionEnd).toBe(position + 1);
    }
    expect(name.value).toBe('AXYZlice');
    expect(team.value).toBe('A');
    expect(handle.current.getDataSource()[0]).toMatchObject({ name: 'Alice', team: 'A' });
    expect(handle.current.getRowEditData()).toEqual([
        { name: 'name', value: { name: 'AXYZlice' } },
        { name: 'team', value: { team: 'A' } },
    ]);
});

test.each(['reload', 'button', 'exit'])('ROW %s drops an unsaved draft even when the server value is unchanged', async action => {
    const handle = React.createRef<any>();
    const props = {
        table: handle, rowKey: 'id', columns: [{ name: 'name', title: 'Name', editable: true }],
        loadData: async () => ({ datas: [{ id: 'a', name: 'Alice' }], total: 1 }),
    };
    const view = render(<Table {...props} editorMode={{ type: 'ROW', rowId: 'a' }} />);
    const editor = await view.findByRole('textbox');
    fireEvent.change(editor, { target: { value: 'Draft' } });
    expect(handle.current.getRowEditData()[0].value).toEqual({ name: 'Draft' });
    expect(handle.current.getDataSource()[0].name).toBe('Alice');
    if (action === 'exit') {
        view.rerender(<Table {...props} editorMode={{ type: 'ROW', rowId: 'b' }} />);
        expect(view.getByRole('gridcell', { name: 'Alice' })).toBeTruthy();
        expect(handle.current.getRowEditData()[0].value).toBeUndefined();
        return;
    }
    if (action === 'button') fireEvent.click(view.getByRole('button', { name: 'refresh' }));
    else await act(async () => { await handle.current.reload(); });
    await waitFor(() => expect((view.getByRole('textbox') as HTMLInputElement).value).toBe('Alice'));
    expect(handle.current.getRowEditData()[0].value).toEqual({ name: 'Alice' });
});

test('a failed reload keeps the active ROW draft', async () => {
    const loadData = jest.fn().mockResolvedValueOnce({ datas: [{ id: 'a', name: 'Alice' }, { id: 'b', name: 'Bob' }], total: 2 })
        .mockRejectedValueOnce(new Error('offline'));
    const { view, handle } = await mount(false, { loadData, editorMode: { type: 'ROW', rowId: 'a' } });
    const editor = view.getByRole('textbox') as HTMLInputElement;
    fireEvent.change(editor, { target: { value: 'Draft' } });
    await act(async () => { await expect(handle.current.reload()).rejects.toThrow('offline'); });
    expect(view.getByRole('textbox') === editor).toBe(true);
    expect(editor.value).toBe('Draft');
    expect(handle.current.getDataSource()[0].name).toBe('Alice');
});

test.each(['CELL', 'ROW'])('a successful load resets stateful %s formatters when row positions are reused', async type => {
    const Formatter = ({ row }: any) => {
        const [checked, setChecked] = React.useState(false);
        return <button onClick={() => setChecked(true)}>{row.name}-{String(checked)}</button>;
    };
    let name = 'Alice';
    const { view, handle } = await mount(false, {
        rowKey: '$index', editorMode: { type, rowId: 2 },
        columns: [
            { name: 'name', title: 'Name', editable: true, formatter: Formatter },
            { name: 'label', title: 'Label' },
        ],
        loadData: async () => ({ datas: [{ name }, { name: 'Other', label: 'Bob' }], total: 2 }),
    });
    fireEvent.click(view.getByRole('button', { name: 'Alice-false' }));
    expect(view.getByRole('button', { name: 'Alice-true' })).toBeTruthy();
    name = 'Carol';
    await act(async () => { await handle.current.reload(); });
    expect(view.getByRole('button', { name: 'Carol-false' })).toBeTruthy();
});

test('grouped editing preserves the expanded detail panel and its space until its owner disappears', async () => {
    const { view, handle } = await mount(true, {
        expandable: { height: 70, expandedRowRender: (row: any) => <span>Details {row.name}</span> },
        onRowsUpdate: (_event: any, commit: any) => commit(),
    });
    fireEvent.click(view.getAllByRole('button', { name: 'expand' })[0]);
    const rows = () => handle.current.getGroupDatas().map((r: any) => r.name || r.$type);
    expect(rows()).toEqual(['GROUP', 'Alice', 'FILL', 'FILL', 'Bob']);
    fireEvent.doubleClick(view.getByRole('gridcell', { name: 'Bob' }));
    const editor = view.getByRole('textbox');
    fireEvent.change(editor, { target: { value: 'Bob edited' } });
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(rows()).toEqual(['GROUP', 'Alice', 'FILL', 'FILL', 'Bob edited']);
    expect(view.getByText('Details Alice')).toBeTruthy();
    expect(handle.current.getDataSource()).toHaveLength(2);
    await act(async () => { await handle.current.del((row: any) => row.id === 'a'); });
    expect(rows()).toEqual(['GROUP', 'Bob edited']);
    expect(view.queryByText(/^Details/)).toBeNull();
});

test('two columns for the same field use independent formatters', async () => {
    const { view } = await mount(false, { columns: [
        { name: 'name', title: '', formatter: ({ row }: any) => <span>{row.name}</span> },
        { name: 'name', title: '', formatter: ({ row }: any) => <span>{row.name.toUpperCase()}</span> },
    ] });
    expect(view.getAllByRole('gridcell').map(cell => cell.textContent)).toEqual(['Alice', 'ALICE', 'Bob', 'BOB']);
});

test('CELL with no onRowsUpdate handler leaves data unchanged on Enter', async () => {
    const { view, handle } = await mount(false);
    fireEvent.keyDown(beginEdit(view), { key: 'Enter' });
    expect(handle.current.getDataSource()[0].name).toBe('Alice');
});

test('CELL refresh discards a draft and reads the next response', async () => {
    const { view, handle } = await mount(false);
    const input = beginEdit(view);
    const refresh = view.getByRole('button', { name: 'refresh' });
    fireEvent.blur(input, { relatedTarget: refresh });
    fireEvent.click(refresh);
    await waitFor(() => expect(handle.current.getDataSource()[0].version).toBe(2));
    expect(handle.current.getDataSource()[0].name).toBe('Alice');
    expect(view.queryByRole('textbox')).toBeNull();
});

test.each(['Enter', 'Tab'])('%s commits exactly once', async key => {
    const onRowsUpdate = jest.fn(async (_event: any, commit: any) => { await commit(); });
    const { view, handle } = await mount(true, { onRowsUpdate });
    const input = beginEdit(view);
    fireEvent.keyDown(input, { key });
    fireEvent.blur(input);
    await waitFor(() => expect(handle.current.getDataSource()[0].name).toBe('Alice edited'));
    expect(onRowsUpdate).toHaveBeenCalledTimes(1);
});

test('Escape cancels without committing on blur', async () => {
    const onRowsUpdate = jest.fn(async (_event: any, commit: any) => { await commit(); });
    const { view, handle } = await mount(true, { onRowsUpdate });
    const input = beginEdit(view);
    fireEvent.keyDown(input, { key: 'Escape' });
    fireEvent.blur(input);
    expect(handle.current.getDataSource()[0].name).toBe('Alice');
    expect(onRowsUpdate).not.toHaveBeenCalled();
});

test('blur alone does not trigger a custom save handler', async () => {
    const onRowsUpdate = jest.fn();
    const { view, handle } = await mount(true, { onRowsUpdate });
    const input = beginEdit(view);
    const target = view.getByRole('gridcell', { name: 'Bob', exact: true });
    fireEvent.blur(input, { relatedTarget: target });
    expect(onRowsUpdate).not.toHaveBeenCalled();
    expect(handle.current.getDataSource()[0].name).toBe('Alice');
});

test('explicit cell commit lasts until the next successful reload', async () => {
    const { view, handle } = await mount(false, { onRowsUpdate: (_event: any, commit: any) => commit() });
    fireEvent.keyDown(beginEdit(view), { key: 'Enter' });
    expect(handle.current.getDataSource()[0].name).toBe('Alice edited');
    await act(async () => { await handle.current.reload(); });
    expect(handle.current.getDataSource()[0].name).toBe('Alice');
});

test('a compound editor does not commit on focus changes', async () => {
    const onRowsUpdate = jest.fn(async (_event: any, commit: any) => { await commit(); });
    const CompoundEditor = React.forwardRef<any, any>((props, ref) => (
        <div>
            <input ref={ref} aria-label="cell editor" value={props.value}
                onChange={event => props.onChange(event.target.value)}
                onBlur={props.onBlur} onKeyDown={props.onKeyDown} />
            <button>inside editor</button>
        </div>
    ));
    const { view, handle } = await mount(true, {
        onRowsUpdate,
        columns: [{ name: 'name', title: 'Name', width: 180, editable: true, editor: CompoundEditor }],
    });
    const input = beginEdit(view);
    const internal = view.getByRole('button', { name: 'inside editor' });
    fireEvent.blur(input, { relatedTarget: internal });
    fireEvent.click(internal);
    expect(onRowsUpdate).not.toHaveBeenCalled();
    expect(view.getByRole('textbox', { name: 'cell editor' })).toBeTruthy();
    const target = view.getByRole('gridcell', { name: 'Bob', exact: true });
    fireEvent.blur(input, { relatedTarget: target });
    expect(handle.current.getDataSource()[0].name).toBe('Alice');
    expect(onRowsUpdate).not.toHaveBeenCalled();
});
