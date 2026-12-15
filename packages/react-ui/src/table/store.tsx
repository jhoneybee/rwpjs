import React from 'react'
import { Column, RowsUpdateEvent, Position } from 'react-data-grid-temp'
import { cloneDeep, get, groupBy, isEqual } from 'lodash'
// eslint-disable-next-line import/no-extraneous-dependencies
import { Key } from 'rc-tree/lib/interface'
import { Row, GroupRowData, ColumnProps, TableProps } from './type'

const isDataRow = (row: Row) => !['GROUP', 'FILL', 'EXPANDABLE'].includes(row.$type)

export type ContextMenu = {
    row: Row,
    rowIdx: number,
    column: Column<any, unknown>
    openEditor: boolean,
    position: Position
}


export function createStore(props: TableProps) {
    const { onBeforeGroupData } = props
    const formatData = (datas: Row[]) => datas.map((ele, index) => ({
        ...ele,
        $index: index + 1,
    }))
    return {
        columns: [] as ColumnProps[],
        // 可见的列的信息
        visibleColumns: null as string[] | null,
        // 展开的表格信息
        expandedRowNumber:  -1,
        // 当前显示的数据
        datas: [] as Row[],
        nextRowIndex: 1,
        // A successful load starts a new editing session even if all field values match.
        loadVersion: 0,
        // 分组数据
        groupDatas: [] as GroupRowData[] | Row[],
        cacheGroupDatas: undefined as GroupRowData[] | Row[] | undefined,
        // 当前数据的总数
        total: 0,
        // 当前第几页
        pageNo: 1,
        // 选中的数据
        selectedRows: new Set<Row[keyof Row]>(),
        // loading的状态
        loading: false,
        // 分组列
        groupColumn: [] as string[],
        // 展开的分组节点信息
        expandedKeys: [] as string[],
        // 右键的上下文
        contextMenu: {} as ContextMenu,
        // 装载数据
        loadRows(rows: any[], pageNo: number) {
            this.datas = formatData(rows)
            if (this.isGroup) this.expandedRowNumber = -1
            this.nextRowIndex = rows.length + 1
            this.loadVersion += 1
            this.pageNo = pageNo
            this.refreshGroups()
        },

        /**
         * 将两个节点进行交换
         * @param node 当前node节点
         * @param targeNode 交换的目标节点
         */
        switchColumns(node: Key, targeNode: Key){
            let column: ColumnProps
            let columnIndex: number
            let targeColumn: ColumnProps
            let targeColumnIndex: number
            this.columns.forEach((value, index) => {
                if (value.name === node){
                    column = value
                    columnIndex = index
                }
                if (value.name === targeNode){
                    targeColumn = value
                    targeColumnIndex = index
                }
            })
            this.columns.splice(columnIndex!, 1, targeColumn!)
            this.columns.splice(targeColumnIndex!, 1, column!)
            props.onChangeColumn?.(this.columns);
        },
        setSelectedRows(keys: Set<Row[keyof Row]>) {
            this.selectedRows = keys
        },
        setExpandedKeys(keys: string[], id: string) {
            this.expandedKeys = keys
            this.groupDatas = this.getGroupDatas(id)
        },
        // 重新装载数据
        reloadRows(rows: any[]) {
            this.loadRows(rows, 1)
        },
        getRowKey(row: Row) {
            return row[props.rowKey || '$index']
        },
        refreshGroups(revealIndices?: ReadonlySet<number>) {
            const visibleRows = new Set(this.groupDatas
                .filter(isDataRow)
                .map(row => this.getRowKey(row)))
            this.cacheGroupDatas = undefined
            if (this.isGroup) {
                this.groupDatas = this.getGroupDatas(undefined, visibleRows, revealIndices)
            }
        },
        getGroupDatas(_id?: string, visibleRows?: Set<unknown>, revealIndices?: ReadonlySet<number>) {

            const { expandedKeys } = this
            const loops = (parent: any, datas: Row[], currentLevel: number) => {
                const groupColumns = this.groupColumn
                if (currentLevel >= groupColumns.length) {
                    return datas.map(ele => ({...ele, $parent: parent}));
                }
                const result: GroupRowData[] = []
                const columnName = groupColumns[currentLevel]
                const groupData = groupBy(datas, columnName)
                Object.keys(groupData).forEach(key => {
                    const dataNode: GroupRowData = {
                        $id: `${parent === null ? 'root' : parent.$id}/${encodeURIComponent(columnName)}:${encodeURIComponent(key)}`,
                        $title: key,
                        $type: 'GROUP',
                        $parent: parent,
                        $column: columnName,
                        $space: (currentLevel + 1) * 20,
                        $level: currentLevel,
                    }
                    result.push({
                        ...dataNode,
                        $children: loops(dataNode, groupData[key], currentLevel + 1)
                    })
                })
                return result
            }
            let groupDatas = this.cacheGroupDatas;
            if (!groupDatas) {
                groupDatas = loops(null, this.datas, 0)
                this.cacheGroupDatas = groupDatas
            }
            const groupIds = new Set<string>()
            const retainedKeys = new Set(expandedKeys)
            const collectIds = (rows: Row[]) => rows.forEach(row => {
                if (row.$type === 'GROUP') {
                    groupIds.add(row.$id)
                    collectIds(row.$children || [])
                } else if (visibleRows?.has(this.getRowKey(row))
                    || (row.$index !== undefined && revealIndices?.has(row.$index))) {
                    let parent = row.$parent
                    while (parent) {
                        retainedKeys.add(parent.$id)
                        parent = parent.$parent
                    }
                }
            })
            collectIds(groupDatas)
            this.expandedKeys = Array.from(retainedKeys).filter(key => groupIds.has(key))
            const expanded = new Set(this.expandedKeys)
            const newData: Row[] = []
            // Every expanded branch needs its filter/order, including after a data change.
            const appendRows = (rows: Row[]) => {
                const visible = onBeforeGroupData ? onBeforeGroupData(rows.slice() as GroupRowData[]) : rows
                visible.forEach(row => {
                    newData.push(row)
                    if (row.$type === 'GROUP' && expanded.has(row.$id)) appendRows(row.$children || [])
                })
            }
            appendRows(groupDatas)

            // Detail panels belong to a source row, not to its previous display position.
            if (this.expandedRowNumber !== -1) {
                const owner = this.groupDatas[this.expandedRowNumber]?.$index
                const index = owner === undefined ? -1 : newData.findIndex(row => row.$index === owner && isDataRow(row))
                this.expandedRowNumber = index
                if (index !== -1) {
                    const fillers = this.groupDatas.filter(row => row.$type === 'FILL')
                    newData.splice(index + 1, 0, ...fillers)
                }
            }
            return newData
        },
        setGroupColumn(groupColumn: string[]) {
            if (isEqual(this.groupColumn, groupColumn)) return
            if (!this.isGroup && this.expandedRowNumber !== -1) {
                this.datas = this.datas.filter(row => row.$type !== 'FILL')
            }
            this.expandedRowNumber = -1
            this.groupColumn = groupColumn.slice()
            this.cacheGroupDatas = undefined
            this.expandedKeys = []
            // 没有分组信息,则不执行分组逻辑
            if (this.groupColumn.length === 0) {
                // 退出分组的时候，清空缓存，重新计算
                this.cacheGroupDatas = undefined
                this.expandedKeys = []
                this.groupDatas = []
                return;
            }
            this.groupDatas = this.getGroupDatas()
        },
        // 设置总数
        setTotal(total: number) {
            this.total = total
        },
        // 设置loading
        setLoading(loading: boolean) {
            this.loading = loading
        },
        // 设置上下文
        setContextMenu(contextMenu: ContextMenu) {
            this.contextMenu = contextMenu
        },
        // 删除数据
        async del(filter: (ele: Row) => boolean) {
            if (this.isGroup) {
                const deleted = new Set(this.groupDatas
                    .filter(row => isDataRow(row) && row.$index !== undefined && filter(row))
                    .map(row => row.$index))
                if (deleted.size === 0) return
                this.datas = this.datas.filter(row => !deleted.has(row.$index))
                this.refreshGroups()
                return
            }
            const delIndex: number[] = []
            const datas = this.datas.filter((row, index) => {
                const isDelete = filter(row)
                if (isDelete) {
                    delIndex.push(index)
                }
                return !isDelete
            })
            if (delIndex.includes(this.expandedRowNumber)) {
                this.expandedRowNumber = -1
                this.datas = datas.filter(row => row.$type !== 'FILL')
            } else {
                this.datas = datas
            }
        },
        // 新增数据
        add(rows: Row[], start = 0) {
            if (rows.length === 0) return
            const addedRows = rows.map((row): Row => {
                const requestedIndex = row.$index ?? 0
                const index = Number.isSafeInteger(requestedIndex) && requestedIndex >= this.nextRowIndex
                    ? requestedIndex : this.nextRowIndex
                this.nextRowIndex = index + 1
                const addedRow: Row = { ...row, $index: index, $state: 'CREATE' }
                delete addedRow.$parent
                return addedRow
            })
            const datas = this.datas.slice()
            let index = start
            if (this.isGroup) {
                // Translate the visible insertion point to a position in the source rows.
                const next = this.groupDatas.slice(start).find(row => isDataRow(row) && row.$index !== undefined)
                index = next ? datas.findIndex(row => row.$index === next.$index) : -1
                if (index < 0) index = start === 0 ? 0 : datas.length
            }
            datas.splice(index, 0, ...addedRows)
            this.datas = datas
            if (this.isGroup) this.refreshGroups(new Set(addedRows.map(row => row.$index!)))
        },
        // 更新数据
        async update(change: (data: Row) => Row) {
            const grouped = this.isGroup
            const editedRows = new Map<number, { before: Row, updated: Row }>()
            let regroup = false
            const rows = this.dataSource.map(before => {
                const rowIndex = before.$index
                const detail = grouped && isDataRow(before) && rowIndex !== undefined
                const after = change(detail ? cloneDeep(before) : before)
                if (isEqual(before, after)) return before
                const updated: Row = { ...after, $state: before.$state ?? 'UPDATE' }
                if (detail && rowIndex !== undefined) {
                    editedRows.set(rowIndex, { before, updated })
                    regroup = regroup || this.groupColumn.some(column => !isEqual(get(before, column), get(updated, column)))
                }
                return updated
            })
            this.setDataSource(rows)
            if (editedRows.size > 0) {
                this.datas = this.datas.map(row => {
                    const edit = row.$index === undefined ? undefined : editedRows.get(row.$index)
                    if (!edit) return row
                    const { before, updated } = edit
                    const sourceRow = { ...row }
                    const fields = new Set([...Object.keys(before), ...Object.keys(updated)])
                    fields.delete('$parent')
                    fields.delete('$index')
                    fields.forEach(field => {
                        if (!Object.prototype.hasOwnProperty.call(updated, field)) delete sourceRow[field]
                        else if (!isEqual(before[field], updated[field])) sourceRow[field] = updated[field]
                    })
                    return sourceRow
                })
                if (regroup || onBeforeGroupData) this.refreshGroups()
                else this.cacheGroupDatas = undefined
            }
        },
        // 提交修改的信息
        commit(e: RowsUpdateEvent, sourceRows?: Row[], sourceLoadVersion?: number) {
            return new Promise<Row[]>(resolve => {
                const rows = sourceRows || this.dataSource.slice()
                const updates: Row[] = []
                const from = e.action === 'CELL_DRAG' ? e.fromRow : e.toRow
                const supported = ['CELL_UPDATE', 'COPY_PASTE', 'CELL_DRAG'].includes(e.action)
                if (supported) {
                    const datas = this.datas.slice()
                    const sameLoad = sourceLoadVersion === undefined || sourceLoadVersion === this.loadVersion
                    for (let i = from; i <= e.toRow; i += 1) {
                        const row = rows[i]
                        if (!row || !isDataRow(row)) continue
                        let index = datas.findIndex(data => data === row || (
                            data.$index !== undefined && data.$index === row.$index
                            && (sameLoad || this.getRowKey(data) === this.getRowKey(row))
                        ))
                        // A row removed from the same load must not match a replacement with the same business key.
                        if (index < 0 && (!sameLoad || row.$index === undefined) && props.rowKey && this.getRowKey(row) != null) {
                            index = datas.findIndex(data => this.getRowKey(data) === this.getRowKey(row))
                        }
                        if (index < 0) continue
                        const updated = { ...datas[index], ...(e.updated as any) }
                        datas[index] = updated
                        // Return the editing context without storing group metadata in the source.
                        updates.push(row.$parent ? { ...updated, $parent: row.$parent } : { ...updated })
                    }
                    this.datas = datas
                    this.refreshGroups()
                }
                resolve(updates)
            })
        },
        get isGroup(){
            return this.groupColumn && this.groupColumn.length > 0
        },
        get dataSource(){
            const isGroup = this.groupColumn && this.groupColumn.length > 0
            const data = isGroup ? this.groupDatas : this.datas
            return data
        },
        setDataSource(datas: any[]){
            if(this.isGroup){
                this.groupDatas = datas
                return
            }
            this.datas = datas
        },
        setExpandedRowNumber(index: number, count: number) {
            const newDataSource = this.dataSource.filter(data => data.$type !== 'FILL')
            if (index !== -1){
                const fillData: Row[] = []
                // 获取要填充的数据
                for (let i = 0; i< count; i += 1) {
                    fillData.push({
                        $type: 'FILL'
                    })
                }
                newDataSource.splice(index + 1, 0, ...fillData)
            }
            // 填充对应的数据到data
            this.setDataSource(newDataSource)
            this.expandedRowNumber = index
        },
        setVisibleColumns(data: string[] | null) {
            this.visibleColumns = data
            props.onChangeColumn?.(this.columns.filter(ele => data?.includes(ele.name)));
        }
    }
}

export type TableStore = ReturnType<typeof createStore>

export const StoreContext = React.createContext<TableStore | null>(null)

export const useStore = () => {
    const store = React.useContext(StoreContext)
    if (!store) {
        throw new Error('useStore must be used within a StoreProvider.')
    }
    return store
}
