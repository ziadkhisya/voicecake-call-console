import type * as React from "react"
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table"

import { cn } from "@/lib/utils"

type DataTableProps<T extends { id: string }> = {
  columns: ColumnDef<T>[]
  data: T[]
  emptyMessage: string
  className?: string
  minWidth?: string
  selectedId?: string
  onRowClick?: (row: T) => void
}

/** Scrollable data table in the page style. Rows are clickable when `onRowClick` is given. */
export function DataTable<T extends { id: string }>({ columns, data, emptyMessage, className, minWidth = "960px", selectedId, onRowClick }: DataTableProps<T>) {
  const table = useReactTable({ data, columns, getCoreRowModel: getCoreRowModel() })

  return (
    <div className={cn("min-w-0 overflow-x-auto", className)}>
      <table className="w-full border-collapse text-[13px]" style={{ minWidth }}>
        <thead>{table.getHeaderGroups().map((group) => (
          <tr key={group.id}>{group.headers.map((header) => (
            <th key={header.id} scope="col" className="whitespace-nowrap px-3 py-2.5 text-left font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
            </th>
          ))}</tr>
        ))}</thead>
        <tbody>
          {table.getRowModel().rows.map((row) => {
            const selected = row.original.id === selectedId
            return (
              <tr
                key={row.id}
                aria-selected={onRowClick ? selected : undefined}
                className={cn(
                  "border-t transition-colors",
                  onRowClick && "cursor-pointer hover:bg-muted/70",
                  selected && "bg-[var(--vc-selected)] hover:bg-[var(--vc-selected)]",
                )}
                onClick={() => onRowClick?.(row.original)}
              >
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className="px-3 py-2.5 align-top">{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
                ))}
              </tr>
            )
          })}
          {!data.length ? <tr className="border-t"><td className="px-3 py-10 text-center text-sm text-muted-foreground" colSpan={columns.length}>{emptyMessage}</td></tr> : null}
        </tbody>
      </table>
    </div>
  )
}

/** Two-line table cell: a strong first line and a muted detail line. */
export function StackCell({ primary, secondary, mono }: { primary: React.ReactNode; secondary?: React.ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <strong className={cn("block font-semibold", mono && "font-mono text-[13px] font-medium tabular-nums")}>{primary}</strong>
      {secondary ? <span className="mt-0.5 block text-xs text-muted-foreground">{secondary}</span> : null}
    </div>
  )
}
