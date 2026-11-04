import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ChevronsUpDown, Columns3, Download, Filter, Search, X } from 'lucide-react'
import { downloadCsv } from '../lib/format'

/*
 * The one table used across the app. Every table gets the same tools: search, filters
 * (pick-lists and number ranges), sortable headers, rows per page with paging, a column
 * picker, comfortable/compact spacing and CSV export of whatever the filters leave.
 *
 * A column's `value` is the plain text or number behind a cell. Search, filters, sorting and
 * the CSV all read it, so what you can find is what you can see. Pass a new `rows` array
 * whenever the values change (for example after an edit).
 */
export interface Column<T> {
  id: string
  /** shown in the header; also the name in menus and the CSV when it is plain text */
  header: ReactNode
  name?: string
  cell?: (row: T) => ReactNode
  value?: (row: T) => string | number | null | undefined
  align?: 'right'
  /** 'select' offers the distinct values; 'range' takes a minimum and maximum */
  filter?: 'select' | 'range'
  sortable?: boolean
  /** off until switched on in the Columns menu */
  hidden?: boolean
  /** can't be hidden (row actions) */
  always?: boolean
  /** left out of the CSV */
  noCsv?: boolean
  /** dropped when the panel is narrow */
  narrowHide?: boolean
  nowrap?: boolean
  className?: string | ((row: T) => string | undefined)
  headClassName?: string
  headTitle?: string
  /** label for stacked mobile layouts */
  label?: string
}

interface Props<T> {
  rows: T[]
  columns: Column<T>[]
  rowKey: (row: T) => string
  /** names the table for screen readers and the CSV file */
  label: string
  searchPlaceholder?: string
  /** extra text to search that isn't in a column */
  searchText?: (row: T) => string
  pageSize?: number
  pageSizes?: number[]
  defaultSort?: { id: string; dir: 'asc' | 'desc' }
  onRowClick?: (row: T) => void
  rowClassName?: (row: T) => string | undefined
  /** a row of extra content shown under a row, or null */
  expanded?: (row: T) => ReactNode | null
  /** replaces the CSV built from the visible columns */
  csv?: (rows: T[]) => (string | number)[][]
  /** totals or notes after the last row of the page */
  footerRow?: ReactNode
  empty?: string
  tableClassName?: string
  /** scroll the table body inside this height, keeping the header in view */
  maxHeight?: number | string
  /** page-specific controls placed in the toolbar */
  toolbar?: ReactNode
  noExport?: boolean
}

type Sort = { id: string; dir: 'asc' | 'desc' } | null

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
function compare(a: unknown, b: unknown) {
  const an = a === null || a === undefined || a === '' || (typeof a === 'number' && !Number.isFinite(a))
  const bn = b === null || b === undefined || b === '' || (typeof b === 'number' && !Number.isFinite(b))
  if (an || bn) return an === bn ? 0 : an ? 1 : -1 // blanks last
  if (isNum(a) && isNum(b)) return a - b
  return collator.compare(String(a), String(b))
}
const textOf = (n: ReactNode) => (typeof n === 'string' || typeof n === 'number' ? String(n) : '')

function Popover({ label, icon, badge, children, align = 'left' }: { label: string; icon: ReactNode; badge?: number; children: ReactNode; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [open])
  return (
    <div className="dt-pop" ref={ref}>
      <button className="btn dt-btn" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((o) => !o)}>
        {icon} {label}
        {!!badge && <span className="dt-badge">{badge}</span>}
      </button>
      {open && (
        <div className={`dt-panel ${align}`} role="dialog" aria-label={label}>
          {children}
        </div>
      )}
    </div>
  )
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  label,
  searchPlaceholder = 'Search this table',
  searchText,
  pageSize = 10,
  pageSizes = [10, 25, 50, 100],
  defaultSort,
  onRowClick,
  rowClassName,
  expanded,
  csv,
  footerRow,
  empty = 'Nothing matches. Clear the search or filters to see every row.',
  tableClassName,
  maxHeight,
  toolbar,
  noExport,
}: Props<T>) {
  const cols = useRef(columns)
  cols.current = columns
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>(defaultSort ?? null)
  const [picks, setPicks] = useState<Record<string, string>>({})
  const [ranges, setRanges] = useState<Record<string, { min: string; max: string }>>({})
  const [page, setPage] = useState(0)
  const [size, setSize] = useState(pageSize)
  const [off, setOff] = useState<Set<string>>(() => new Set(columns.filter((c) => c.hidden).map((c) => c.id)))
  const [dense, setDense] = useState(false)

  const visible = columns.filter((c) => !off.has(c.id))
  const filterable = columns.filter((c) => c.filter && c.value)

  // distinct values for the pick-list filters
  const options = useMemo(() => {
    const out: Record<string, string[]> = {}
    for (const c of cols.current) {
      if (c.filter !== 'select' || !c.value) continue
      const set = new Set<string>()
      for (const r of rows) {
        const v = c.value(r)
        if (v !== null && v !== undefined && v !== '') set.add(String(v))
      }
      out[c.id] = [...set].sort((a, b) => collator.compare(a, b))
    }
    return out
  }, [rows])

  const result = useMemo(() => {
    const cs = cols.current
    const needle = query.trim().toLowerCase()
    let list = rows.filter((r) => {
      if (needle) {
        const hay = (cs.map((c) => String(c.value?.(r) ?? textOf(c.cell?.(r) ?? ''))).join(' ') + ' ' + (searchText?.(r) ?? '')).toLowerCase()
        if (!needle.split(/\s+/).every((w) => hay.includes(w))) return false
      }
      for (const c of cs) {
        if (!c.value) continue
        const pick = picks[c.id]
        if (pick && String(c.value(r) ?? '') !== pick) return false
        const rg = ranges[c.id]
        if (rg && (rg.min !== '' || rg.max !== '')) {
          const v = c.value(r)
          if (!isNum(v)) return false
          if (rg.min !== '' && v < Number(rg.min)) return false
          if (rg.max !== '' && v > Number(rg.max)) return false
        }
      }
      return true
    })
    const sc = sort && cs.find((c) => c.id === sort.id)
    if (sc?.value) {
      const f = sc.value
      const dir = sort!.dir === 'asc' ? 1 : -1
      list = [...list].sort((a, b) => {
        const x = f(a)
        const y = f(b)
        const blank = (v: unknown) => v === null || v === undefined || v === '' || (typeof v === 'number' && !Number.isFinite(v))
        if (blank(x) || blank(y)) return compare(x, y) // blanks stay last either way
        return compare(x, y) * dir
      })
    }
    return list
  }, [rows, query, picks, ranges, sort, searchText])

  const pages = Math.max(1, Math.ceil(result.length / size))
  const cur = Math.min(page, pages - 1)
  const start = cur * size
  const shown = result.slice(start, start + size)

  const activeFilters = [
    ...Object.entries(picks).filter(([, v]) => v).map(([id, v]) => ({ id, text: `${nameOf(columns.find((c) => c.id === id)!)}: ${v}` })),
    ...Object.entries(ranges)
      .filter(([, r]) => r.min !== '' || r.max !== '')
      .map(([id, r]) => ({ id, text: `${nameOf(columns.find((c) => c.id === id)!)}: ${r.min !== '' ? r.min : '…'} to ${r.max !== '' ? r.max : '…'}` })),
  ]
  const clearFilter = (id: string) => {
    setPicks((p) => ({ ...p, [id]: '' }))
    setRanges((r) => ({ ...r, [id]: { min: '', max: '' } }))
    setPage(0)
  }
  const clearAll = () => {
    setQuery('')
    setPicks({})
    setRanges({})
    setPage(0)
  }

  const toggleSort = (id: string) => {
    setSort((s) => (s?.id !== id ? { id, dir: 'asc' } : s.dir === 'asc' ? { id, dir: 'desc' } : null))
    setPage(0)
  }

  const exportCsv = () => {
    const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    if (csv) return downloadCsv(`${slug}.csv`, csv(result))
    const use = visible.filter((c) => !c.noCsv && (c.value || c.cell))
    downloadCsv(`${slug}.csv`, [
      use.map((c) => nameOf(c)),
      ...result.map((r) => use.map((c) => c.value?.(r) ?? textOf(c.cell?.(r) ?? '') ?? '').map((v) => (v === null || v === undefined ? '' : v))),
    ])
  }

  const colSpan = visible.length
  const filtered = result.length !== rows.length
  const rangeText = result.length === 0 ? '0 rows' : `${start + 1}–${Math.min(result.length, start + size)} of ${result.length.toLocaleString()}`

  // page numbers: first, last and a few around the current page
  const numbers: (number | 'gap')[] = []
  for (let i = 0; i < pages; i++) {
    if (i === 0 || i === pages - 1 || Math.abs(i - cur) <= 1) numbers.push(i)
    else if (numbers[numbers.length - 1] !== 'gap') numbers.push('gap')
  }

  return (
    <div className={`dt ${dense ? 'dense' : ''}`}>
      <div className="dt-bar">
        <label className="dt-search">
          <Search size={15} aria-hidden />
          <input
            className="input"
            type="search"
            value={query}
            placeholder={searchPlaceholder}
            aria-label={`Search ${label}`}
            onChange={(e) => {
              setQuery(e.target.value)
              setPage(0)
            }}
          />
        </label>
        {filterable.length > 0 && (
          <Popover label="Filters" icon={<Filter size={15} />} badge={activeFilters.length}>
            <div className="dt-filters">
              {filterable.map((c) =>
                c.filter === 'select' ? (
                  <label key={c.id} className="field">
                    {nameOf(c)}
                    <select
                      className="select"
                      value={picks[c.id] ?? ''}
                      onChange={(e) => {
                        setPicks((p) => ({ ...p, [c.id]: e.target.value }))
                        setPage(0)
                      }}
                    >
                      <option value="">All</option>
                      {(options[c.id] ?? []).map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <div key={c.id} className="field">
                    {nameOf(c)}
                    <span className="dt-range">
                      <input
                        className="input"
                        type="number"
                        inputMode="decimal"
                        placeholder="Min"
                        aria-label={`${nameOf(c)} minimum`}
                        value={ranges[c.id]?.min ?? ''}
                        onChange={(e) => {
                          setRanges((r) => ({ ...r, [c.id]: { min: e.target.value, max: r[c.id]?.max ?? '' } }))
                          setPage(0)
                        }}
                      />
                      <input
                        className="input"
                        type="number"
                        inputMode="decimal"
                        placeholder="Max"
                        aria-label={`${nameOf(c)} maximum`}
                        value={ranges[c.id]?.max ?? ''}
                        onChange={(e) => {
                          setRanges((r) => ({ ...r, [c.id]: { min: r[c.id]?.min ?? '', max: e.target.value } }))
                          setPage(0)
                        }}
                      />
                    </span>
                  </div>
                ),
              )}
              <button className="btn" onClick={clearAll} disabled={!activeFilters.length && !query}>
                Clear search and filters
              </button>
            </div>
          </Popover>
        )}
        {toolbar}
        <span className="dt-spacer" />
        <Popover label="View" icon={<Columns3 size={15} />} align="right">
          <div className="dt-cols">
            <div className="dt-sub">Columns</div>
            {columns
              .filter((c) => !c.always && (c.name || typeof c.header === 'string'))
              .map((c) => (
                <label key={c.id} className="dt-check">
                  <input
                    type="checkbox"
                    checked={!off.has(c.id)}
                    onChange={() =>
                      setOff((o) => {
                        const n = new Set(o)
                        if (n.has(c.id)) n.delete(c.id)
                        else n.add(c.id)
                        return n
                      })
                    }
                  />
                  {nameOf(c)}
                </label>
              ))}
            <div className="dt-sub">Spacing</div>
            <div className="seg" role="group" aria-label="Row spacing">
              <button aria-pressed={!dense} onClick={() => setDense(false)}>
                Comfortable
              </button>
              <button aria-pressed={dense} onClick={() => setDense(true)}>
                Compact
              </button>
            </div>
          </div>
        </Popover>
        {!noExport && (
          <button className="btn dt-btn" onClick={exportCsv} disabled={result.length === 0} title="Download the rows that match as a spreadsheet">
            <Download size={15} /> Export
          </button>
        )}
      </div>

      {(activeFilters.length > 0 || query) && (
        <div className="dt-chips" aria-label="Active filters">
          {query && (
            <button className="chip" onClick={() => setQuery('')}>
              Search: “{query}” <X size={12} aria-hidden />
            </button>
          )}
          {activeFilters.map((f) => (
            <button key={f.id} className="chip" onClick={() => clearFilter(f.id)}>
              {f.text} <X size={12} aria-hidden />
            </button>
          ))}
          <button className="link-btn" onClick={clearAll}>
            Clear all
          </button>
        </div>
      )}

      <div className={`table-wrap ${maxHeight ? 'dt-scroll' : ''}`} style={maxHeight ? { maxHeight } : undefined}>
        <table className={tableClassName} aria-label={label}>
          <thead>
            <tr>
              {visible.map((c) => {
                const sortable = c.sortable !== false && !!c.value
                const dir = sort?.id === c.id ? sort.dir : null
                return (
                  <th
                    key={c.id}
                    className={[c.align === 'right' ? 'r' : '', c.narrowHide ? 'narrow-hide' : '', c.headClassName ?? ''].join(' ').trim() || undefined}
                    title={c.headTitle}
                    aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : sortable ? 'none' : undefined}
                  >
                    {sortable ? (
                      <button className={`th-sort ${dir ? 'on' : ''}`} onClick={() => toggleSort(c.id)} title={`Sort by ${nameOf(c)}`}>
                        {c.header}
                        {dir === 'asc' ? <ArrowUp size={12} aria-hidden /> : dir === 'desc' ? <ArrowDown size={12} aria-hidden /> : <ChevronsUpDown size={12} aria-hidden className="idle" />}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const key = rowKey(r)
              const extra = expanded?.(r)
              return (
                <Fragment key={key}>
                  <tr className={rowClassName?.(r)} onClick={onRowClick ? () => onRowClick(r) : undefined} style={onRowClick ? { cursor: 'pointer' } : undefined}>
                    {visible.map((c) => {
                      const cn = typeof c.className === 'function' ? c.className(r) : c.className
                      return (
                        <td
                          key={c.id}
                          className={[c.align === 'right' ? 'r' : '', c.narrowHide ? 'narrow-hide' : '', cn ?? ''].join(' ').trim() || undefined}
                          data-label={c.label}
                          style={c.nowrap ? { whiteSpace: 'nowrap' } : undefined}
                        >
                          {c.cell ? c.cell(r) : (c.value?.(r) ?? '')}
                        </td>
                      )
                    })}
                  </tr>
                  {extra && (
                    <tr className="dt-expanded">
                      <td colSpan={colSpan}>{extra}</td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
          {footerRow && <tfoot>{footerRow}</tfoot>}
        </table>
        {result.length === 0 && <div className="empty">{rows.length === 0 ? 'Nothing here yet.' : empty}</div>}
      </div>

      <div className="dt-foot">
        <span className="dt-count" role="status" aria-live="polite">
          {rangeText}
          {filtered && ` (filtered from ${rows.length.toLocaleString()})`}
        </span>
        <label className="dt-size">
          Rows per page
          <select
            className="select"
            value={size}
            onChange={(e) => {
              setSize(Number(e.target.value))
              setPage(0)
            }}
          >
            {[...new Set([...pageSizes, pageSize])]
              .sort((a, b) => a - b)
              .map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
          </select>
        </label>
        {pages > 1 && (
          <nav className="dt-pager" aria-label={`${label} pages`}>
            <button className="btn icon" onClick={() => setPage(0)} disabled={cur === 0} aria-label="First page">
              <ChevronsLeft size={15} />
            </button>
            <button className="btn icon" onClick={() => setPage(cur - 1)} disabled={cur === 0} aria-label="Previous page">
              <ChevronLeft size={15} />
            </button>
            {numbers.map((n, i) =>
              n === 'gap' ? (
                <span key={`g${i}`} className="dt-gap" aria-hidden>
                  …
                </span>
              ) : (
                <button key={n} className={`btn dt-num ${n === cur ? 'on' : ''}`} aria-current={n === cur ? 'page' : undefined} onClick={() => setPage(n)}>
                  {n + 1}
                </button>
              ),
            )}
            <button className="btn icon" onClick={() => setPage(cur + 1)} disabled={cur >= pages - 1} aria-label="Next page">
              <ChevronRight size={15} />
            </button>
            <button className="btn icon" onClick={() => setPage(pages - 1)} disabled={cur >= pages - 1} aria-label="Last page">
              <ChevronsRight size={15} />
            </button>
          </nav>
        )}
      </div>
    </div>
  )
}

function nameOf<T>(c: Column<T>) {
  return c.name ?? (typeof c.header === 'string' ? c.header : c.id)
}
