import type { ReactNode } from "react"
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
  selectedId?: string
  onRowClick?: (row: T) => void
}

export function DataTable<T extends { id: string }>({ columns, data, emptyMessage, className, selectedId, onRowClick }: DataTableProps<T>) {
  const table = useReactTable({ data, columns, getCoreRowModel: getCoreRowModel() })

  return (
    <table className={className || "leads-table"}>
      <thead>{table.getHeaderGroups().map((group) => (
        <tr key={group.id}>{group.headers.map((header) => (
          <th key={header.id} scope="col">
            {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
          </th>
        ))}</tr>
      ))}</thead>
      <tbody>
        {table.getRowModel().rows.map((row) => (
          <tr
            key={row.id}
            className={row.original.id === selectedId ? "selected" : ""}
            onClick={() => onRowClick?.(row.original)}
          >
            {row.getVisibleCells().map((cell) => (
              <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
            ))}
          </tr>
        ))}
        {!data.length ? <tr><td className="empty-table-cell" colSpan={columns.length}>{emptyMessage}</td></tr> : null}
      </tbody>
    </table>
  )
}

export function FilterBar({ children, className }: { children: ReactNode; className?: string }) {
  return <aside className={cn("leads-filters", className)}>{children}</aside>
}

export function StatusBadge({ children, tone }: { children: ReactNode; tone?: "positive" | "negative" }) {
  return <span className={cn("crm-tag", tone)}>{children}</span>
}

export function DetailPanel({ children, className }: { children: ReactNode; className?: string }) {
  return <aside className={cn("lead-inspector-panel", className)}>{children}</aside>
}
