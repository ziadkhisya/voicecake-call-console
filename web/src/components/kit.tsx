// Shared page building blocks. Styles live in the "Kit" section of index.css.
import { useEffect, useRef, type ReactNode } from "react"

export function PageHead({ eyebrow, title, sub, children }: { eyebrow: string; title: string; sub?: ReactNode; children?: ReactNode }) {
  return <header className="panel page-head"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1>{sub ? <p>{sub}</p> : null}</div>{children ? <div className="row">{children}</div> : null}</header>
}

export function Stats({ items }: { items: [label: string, value: ReactNode, note?: ReactNode][] }) {
  return <section className="stats">{items.map(([label, value, note]) => <div className="stat" key={label}><span className="eyebrow">{label}</span><strong>{value}</strong>{note ? <small className="muted">{note}</small> : null}</div>)}</section>
}

// Checkbox list for picking several values.
export function Checks({ items, selected, onChange }: { items: readonly Option[]; selected: string[]; onChange: (next: string[]) => void }) {
  return <div className="checks">{items.map((item) => { const [key, text] = typeof item === "string" ? [item, item] : item; return <label key={key}><input type="checkbox" checked={selected.includes(key)} onChange={() => onChange(selected.includes(key) ? selected.filter((value) => value !== key) : [...selected, key])} />{text}</label> })}</div>
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>
}

export type Option = string | readonly [value: string, label: string]

export function Select({ label, value, onChange, options, all, disabled }: { label: string; value: string; onChange: (value: string) => void; options: readonly Option[]; all?: string; disabled?: boolean }) {
  return <Field label={label}><select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
    {all ? <option value="">{all}</option> : null}
    {options.map((option) => { const [key, text] = typeof option === "string" ? [option, option] : option; return <option key={key} value={key}>{text}</option> })}
  </select></Field>
}

// Labelled progress bar: label and note on top, bar and value below.
export function Bar({ label, value, percent, note }: { label: ReactNode; value: ReactNode; percent?: number; note?: ReactNode }) {
  return <div className="list"><div className="row"><strong>{label}</strong><span className="muted push">{note}</span></div><div className="row"><div className="bar"><i style={{ width: `${Math.min(100, Math.max(2, percent || 0))}%` }} /></div><span className="mono">{value}</span></div></div>
}

export type Column<T> = readonly [header: string, cell: (row: T) => ReactNode]

export function Table<T extends { id: string }>({ columns, rows, empty, selected, onSelect }: { columns: readonly Column<T>[]; rows: T[]; empty: ReactNode; selected?: string; onSelect?: (row: T) => void }) {
  return <div className="table-wrap"><table className={onSelect ? "table pick" : "table"}>
    <thead><tr>{columns.map(([header]) => <th key={header}>{header}</th>)}</tr></thead>
    <tbody>{rows.length ? rows.map((row) => <tr key={row.id} className={row.id === selected ? "selected" : undefined} onClick={onSelect && (() => onSelect(row))}>
      {columns.map(([header, cell]) => <td key={header}>{cell(row)}</td>)}
    </tr>) : <tr><td className="empty" colSpan={columns.length}>{empty}</td></tr>}</tbody>
  </table></div>
}

// Native modal dialog. Escape (the cancel event) and the close button both call onClose, so page state stays in sync.
export function Modal({ open, onClose, title, sub, children }: { open: boolean; onClose: () => void; title: string; sub?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const dialog = ref.current; if (open && !dialog?.open) dialog?.showModal(); if (!open && dialog?.open) dialog.close() }, [open])
  return <dialog ref={ref} className="panel modal" onCancel={onClose}>
    <header className="row"><div><h2>{title}</h2>{sub ? <p className="muted">{sub}</p> : null}</div><button className="btn small push" type="button" aria-label="Close" onClick={onClose}>✕</button></header>
    {open ? children : null}
  </dialog>
}
