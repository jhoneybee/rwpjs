import React, { useState, useRef, useImperativeHandle, useEffect, RefObject } from 'react'
import { EditorProps, Column } from 'react-data-grid-temp';

interface CellEditorProps {
    ref?: RefObject<HTMLElement>,
    row: any,
    column: Column<any>
    style: React.CSSProperties
    value: any,
    onChange: (value: any) => void
}
interface DefaultEditorProps {
    // eslint-disable-next-line react/no-unused-prop-types
    node: React.FunctionComponent<CellEditorProps> | React.ComponentClass<CellEditorProps, any>
    extProps: EditorProps<any, any, unknown>
    rowKey?: string
}

export const DefaultEditor = React.forwardRef((props: DefaultEditorProps, ref) => {
    const [value, setValue] = useState(props.extProps.value)
    const valueRef = useRef(props.extProps.value)
    const inputRef = useRef<HTMLElement>(null);
    const rowKey = props.extProps.row[props.rowKey || '$index']

    useImperativeHandle(ref, () => ({
        getValue: () => ({ [props.extProps.column.key]: valueRef.current }),
        getInputNode: () => inputRef.current,
    }))

    useEffect(() => {
        valueRef.current = props.extProps.value
        setValue(props.extProps.value)
    }, [props.extProps.value, rowKey, props.extProps.column.key])

    useEffect(() => {
        if (inputRef.current && inputRef.current.focus) {
            inputRef.current.focus()
        }
    }, [])

    return (
        <props.node
            row={props.extProps.row}
            column={props.extProps.column}
            ref={inputRef}
            style={{ height: props.extProps.height }}
            value={value}
            onChange={(changeValue: any) => {
                valueRef.current = changeValue
                setValue(changeValue)
            }}
        />
    )
})
