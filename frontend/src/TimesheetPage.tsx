import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowUpDown,
  Calendar,
  CalendarX2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clock3,
  Download,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react'
import { api, errorMessage } from './api'

type ViewMode = 'daily' | 'weekly' | 'month'
type DetailSortField = 'date' | 'project' | 'task_category'
type SummarySortField =
  | 'faculty'
  | 'department'
  | 'work_hours'
  | 'leave_days'
  | 'holidays'
  | 'accounted_hours'
  | 'days_worked'
  | 'avg_hours_per_day'
  | 'tasks_logged'
  | 'last_log_date'
type SortDir = 'asc' | 'desc'

interface TimesheetEntry {
  entry_id: string
  project: string
  task_category: string
  task_no: string
  task_title: string
  work_hours: number
  work_minutes: number
  row_type: 'work' | 'weekend' | 'holiday' | 'leave' | 'missed' | 'scheduled'
  status: string
}

interface TimesheetDayGroup {
  date: string
  date_formatted: string
  day_short: string
  day_of_week: number
  day_type: 'weekday' | 'weekend' | 'holiday' | 'leave'
  daily_total: number
  daily_status: 'full' | 'partial' | 'zero'
  entries: TimesheetEntry[]
}

interface TimesheetEmployee {
  id: number
  full_name: string
  initials: string
  employee_id: string
  company: string
  department_role: string
  department_name: string
  designation: string
  period_label: string
}

interface TimesheetSummary {
  total_work_hours: number
  logged_days: number
  avg_hours_per_day: number
  leave_days: number
  on_leave_days: number
  half_day_days: number
  missed_lectures: number
  cancelled_lectures: number
  completed_lectures: number
  scheduled_lectures: number
  holiday_days: number
  holiday_labels: string[]
  weekend_days: number
  shift_day_hours: number
  full_day_threshold_hours: number
  half_day_threshold_hours: number
  leave_holiday_hours: number
  total_accounted_hours: number
}

interface TimesheetResponse {
  employee: TimesheetEmployee
  period: {
    view_mode: ViewMode
    start_date: string
    end_date: string
    month: number
    year: number
    period_label: string
  }
  summary: TimesheetSummary
  days: TimesheetDayGroup[]
}

interface AdminSummaryItem {
  faculty_id: number
  full_name: string
  employee_id: string
  department_name: string
  designation: string
  work_hours: number
  leave_days: number
  holidays: number
  accounted_hours: number
  days_worked: number
  working_days: number
  avg_hours_per_day: number
  tasks_logged: number
  last_log_date: string
  last_log_iso: string
}

interface AdminSummaryResponse {
  period: {
    view_mode: ViewMode
    start_date: string
    end_date: string
    month: number
    year: number
    period_label: string
  }
  summary: {
    faculty_count: number
    total_work_hours: number
    total_leave_days: number
    total_holiday_days: number
    total_accounted_hours: number
    total_days_worked: number
    total_working_days: number
    overall_avg_hours_per_day: number
    total_tasks_logged: number
  }
  items: AdminSummaryItem[]
}

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0)
}

function DownloadDropdown({
  onSelectFormat,
  exportingFormat,
  disabled,
  showLabel = false,
}: {
  onSelectFormat: (fmt: 'pdf' | 'xlsx') => void
  exportingFormat: 'pdf' | 'xlsx' | null
  disabled?: boolean
  showLabel?: boolean
}) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [open])

  return (
    <div className="ts-dl-wrap" ref={containerRef}>
      <button
        type="button"
        className={showLabel ? 'ts-download-btn' : 'ts-icon-btn ts-action-btn'}
        disabled={disabled || exportingFormat !== null}
        onClick={() => setOpen((prev) => !prev)}
        title="Download Timesheet (PDF / Excel)"
        aria-label="Download Timesheet"
        aria-expanded={open}
      >
        <Download size={15} />
        {showLabel && (
          <span>
            {exportingFormat === 'pdf'
              ? 'Exporting PDF...'
              : exportingFormat === 'xlsx'
              ? 'Exporting Excel...'
              : 'Download'}
          </span>
        )}
      </button>

      {open && (
        <div className="ts-dl-menu" role="menu">
          <button
            type="button"
            className="ts-dl-menu-item"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onSelectFormat('pdf')
            }}
          >
            <FileText size={15} className="ts-dl-pdf-icon" />
            <div className="ts-dl-menu-copy">
              <strong>Download PDF</strong>
              <span>Formatted report (.pdf)</span>
            </div>
          </button>
          <button
            type="button"
            className="ts-dl-menu-item"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onSelectFormat('xlsx')
            }}
          >
            <FileSpreadsheet size={15} className="ts-dl-excel-icon" />
            <div className="ts-dl-menu-copy">
              <strong>Download Excel</strong>
              <span>Spreadsheet workbook (.xlsx)</span>
            </div>
          </button>
        </div>
      )}
    </div>
  )
}

function triggerBlobDownload(blobData: BlobPart, mimeType: string, filename: string) {
  const blob = new Blob([blobData], { type: mimeType })
  const url = window.URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.setAttribute('download', filename)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.URL.revokeObjectURL(url)
}

function TimesheetDetailContent({
  data,
  loading,
  sortBy,
  onSort,
}: {
  data: TimesheetResponse | null
  loading: boolean
  sortBy: DetailSortField
  onSort: (field: DetailSortField) => void
}) {
  const [currentPage, setCurrentPage] = useState<number>(1)
  const [rowsPerPage, setRowsPerPage] = useState<number>(10)

  const days = useMemo(() => data?.days ?? [], [data])
  const totalDays = days.length
  const effectivePageSize = rowsPerPage === -1 ? Math.max(1, totalDays) : rowsPerPage
  const totalPages = Math.max(1, Math.ceil(totalDays / effectivePageSize))
  const safePage = Math.min(currentPage, totalPages)

  const paginatedDays = useMemo(() => {
    if (rowsPerPage === -1) return days
    const start = (safePage - 1) * rowsPerPage
    return days.slice(start, start + rowsPerPage)
  }, [days, rowsPerPage, safePage])

  const showingFrom = totalDays === 0 ? 0 : (safePage - 1) * effectivePageSize + 1
  const showingTo = totalDays === 0 ? 0 : Math.min(totalDays, safePage * effectivePageSize)

  const pageNumbers = useMemo(() => {
    const pages: number[] = []
    const maxButtons = 5
    let start = Math.max(1, safePage - 2)
    const end = Math.min(totalPages, start + maxButtons - 1)
    start = Math.max(1, end - maxButtons + 1)
    for (let i = start; i <= end; i++) pages.push(i)
    return pages
  }, [safePage, totalPages])

  const employee = data?.employee
  const summary = data?.summary

  const holidaySubtitle = useMemo(() => {
    if (!summary || !summary.holiday_labels.length) return 'No holidays in period'
    if (summary.holiday_labels.length <= 2) return summary.holiday_labels.join(' · ')
    return `${summary.holiday_labels.slice(0, 2).join(' · ')} +${summary.holiday_labels.length - 2} more`
  }, [summary])

  const getDayBadgeClass = (day: TimesheetDayGroup) => {
    if (day.day_of_week === 5) return 'ts-day-pill ts-day-sat'
    if (day.day_of_week === 6) return 'ts-day-pill ts-day-sun'
    return 'ts-day-pill ts-day-wk'
  }

  const getHoursCellClass = (rowType: TimesheetEntry['row_type']) => {
    if (rowType === 'weekend') return 'ts-hours-cell ts-cell-weekend'
    if (rowType === 'holiday') return 'ts-hours-cell ts-cell-holiday'
    if (rowType === 'leave' || rowType === 'missed') return 'ts-hours-cell ts-cell-leave'
    if (rowType === 'scheduled') return 'ts-hours-cell ts-cell-scheduled'
    return 'ts-hours-cell ts-cell-work'
  }

  const getDailyTotalClass = (day: TimesheetDayGroup) => {
    const base =
      day.daily_status === 'full'
        ? 'ts-total-full'
        : day.daily_status === 'partial'
        ? 'ts-total-partial'
        : 'ts-total-zero'
    if (day.day_type === 'holiday') return `ts-daily-total-cell ${base} ts-cell-holiday`
    if (day.day_type === 'leave') return `ts-daily-total-cell ${base} ts-cell-leave`
    if (day.day_type === 'weekend') return `ts-daily-total-cell ${base} ts-cell-weekend`
    return `ts-daily-total-cell ${base}`
  }

  return (
    <>
      {/* Employee Profile Banner Card */}
      <section className="ts-employee-card">
        <div className="ts-employee-left">
          <div className="ts-avatar">{employee?.initials || 'AE'}</div>
          <div>
            <div className="ts-employee-name">{employee?.full_name || 'Loading...'}</div>
            <div className="ts-employee-id">Employee ID: {employee?.employee_id || '—'}</div>
          </div>
        </div>

        <div className="ts-employee-meta">
          <div className="ts-meta-col">
            <span className="ts-meta-label">INSTITUTION</span>
            <strong className="ts-meta-value">{employee?.company || '—'}</strong>
          </div>
          <div className="ts-meta-col">
            <span className="ts-meta-label">DEPARTMENT / ROLE</span>
            <strong className="ts-meta-value">{employee?.department_role || '—'}</strong>
          </div>
          <div className="ts-meta-col">
            <span className="ts-meta-label">PERIOD</span>
            <strong className="ts-meta-value">{employee?.period_label || '—'}</strong>
          </div>
        </div>
      </section>

      {/* 4 KPI Summary Cards */}
      <section className="ts-kpi-grid">
        <div className="ts-kpi-card">
          <div className="ts-kpi-left">
            <div className="ts-kpi-icon ts-kpi-icon-blue">
              <Clock3 size={18} />
            </div>
            <div className="ts-kpi-copy">
              <div className="ts-kpi-label">Total Work Hour</div>
              <div className="ts-kpi-sub">
                {summary?.logged_days ?? 0} days logged · {summary?.avg_hours_per_day ?? 0} h avg
              </div>
            </div>
          </div>
          <div className="ts-kpi-val">{summary?.total_work_hours ?? 0} h</div>
        </div>

        <div className="ts-kpi-card">
          <div className="ts-kpi-left">
            <div className="ts-kpi-icon ts-kpi-icon-amber">
              <CalendarX2 size={18} />
            </div>
            <div className="ts-kpi-copy">
              <div className="ts-kpi-label">Leave &amp; Absence</div>
              <div className="ts-kpi-sub">
                Leave {summary?.on_leave_days ?? 0} · Half {summary?.half_day_days ?? 0} · Missed {summary?.missed_lectures ?? 0}
              </div>
            </div>
          </div>
          <div className="ts-kpi-val">{summary?.leave_days ?? 0} d</div>
        </div>

        <div className="ts-kpi-card">
          <div className="ts-kpi-left">
            <div className="ts-kpi-icon ts-kpi-icon-pink">
              <Star size={18} />
            </div>
            <div className="ts-kpi-copy">
              <div className="ts-kpi-label">Public Holidays</div>
              <div className="ts-kpi-sub" title={summary?.holiday_labels?.join(', ')}>
                {holidaySubtitle}
              </div>
            </div>
          </div>
          <div className="ts-kpi-val">{summary?.holiday_days ?? 0} d</div>
        </div>

        <div className="ts-kpi-card">
          <div className="ts-kpi-left">
            <div className="ts-kpi-icon ts-kpi-icon-solid">
              <CheckSquare size={18} />
            </div>
            <div className="ts-kpi-copy">
              <div className="ts-kpi-label">Total Accounted Hours</div>
              <div className="ts-kpi-sub">
                Work {summary?.total_work_hours ?? 0} h + Leave/Holiday {summary?.leave_holiday_hours ?? 0} h
              </div>
            </div>
          </div>
          <div className="ts-kpi-val">{summary?.total_accounted_hours ?? 0} h</div>
        </div>
      </section>

      {/* Main Timesheet Table */}
      <section className="ts-table-card">
        <div className="ts-table-scroll">
          <table className="ts-table">
            <thead>
              <tr>
                <th>
                  <button type="button" className="ts-sort-header" onClick={() => { setCurrentPage(1); onSort('date') }}>
                    <span>DATE</span>
                    <ArrowUpDown size={12} className={sortBy === 'date' ? 'ts-sort-active' : ''} />
                  </button>
                </th>
                <th>DAY</th>
                <th>
                  <button type="button" className="ts-sort-header" onClick={() => { setCurrentPage(1); onSort('project') }}>
                    <span>COURSE / UNIT</span>
                    <ArrowUpDown size={12} className={sortBy === 'project' ? 'ts-sort-active' : ''} />
                  </button>
                </th>
                <th>
                  <button type="button" className="ts-sort-header" onClick={() => { setCurrentPage(1); onSort('task_category') }}>
                    <span>TASK CATEGORY</span>
                    <ArrowUpDown size={12} className={sortBy === 'task_category' ? 'ts-sort-active' : ''} />
                  </button>
                </th>
                <th>CODE</th>
                <th>TASK TITLE / WORK DESCRIPTION</th>
                <th className="ts-col-num">WORK HOURS</th>
                <th className="ts-col-total">DAILY TOTAL</th>
              </tr>
            </thead>
            <tbody>
              {loading && !data ? (
                <tr>
                  <td colSpan={8} className="ts-empty-cell">
                    Loading timesheet records...
                  </td>
                </tr>
              ) : paginatedDays.length === 0 ? (
                <tr>
                  <td colSpan={8} className="ts-empty-cell">
                    No timesheet records found for {data?.period?.period_label || 'this period'}.
                  </td>
                </tr>
              ) : (
                paginatedDays.map((day) => {
                  const span = day.entries.length
                  return day.entries.map((entry, idx) => {
                    const isLastInDay = idx === span - 1
                    return (
                      <tr
                        key={entry.entry_id}
                        className={`ts-row ${isLastInDay ? 'ts-day-end-row' : 'ts-day-mid-row'}`}
                      >
                        {idx === 0 && (
                          <td rowSpan={span} className="ts-date-cell">
                            {day.date_formatted}
                          </td>
                        )}
                        {idx === 0 && (
                          <td rowSpan={span} className="ts-day-cell">
                            <span className={getDayBadgeClass(day)}>{day.day_short}</span>
                          </td>
                        )}
                        <td className="ts-project-cell">{entry.project}</td>
                        <td className="ts-category-cell">{entry.task_category}</td>
                        <td className="ts-code-cell">{entry.task_no}</td>
                        <td className="ts-desc-cell">{entry.task_title}</td>
                        <td className={getHoursCellClass(entry.row_type)}>
                          {entry.work_hours.toFixed(1)}
                        </td>
                        {idx === 0 && (
                          <td rowSpan={span} className={getDailyTotalClass(day)}>
                            {day.daily_total.toFixed(1)}
                          </td>
                        )}
                      </tr>
                    )
                  })
                })
              )}
            </tbody>
            {paginatedDays.length > 0 && (
              <tfoot>
                <tr className="ts-table-footer-row">
                  <td colSpan={6} className="ts-footer-label">
                    TOTAL LOGGED WORK HOURS
                  </td>
                  <td className="ts-footer-spacer" />
                  <td className="ts-footer-total">
                    {(summary?.total_work_hours ?? 0).toFixed(1)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>

      {/* Bottom Pagination Bar */}
      <div className="ts-pagination-bar">
        <div className="ts-showing-text">
          Showing {showingFrom} to {showingTo} of {totalDays}
        </div>

        <div className="ts-page-controls">
          <button
            type="button"
            className="ts-page-btn"
            disabled={safePage <= 1}
            onClick={() => setCurrentPage(1)}
            aria-label="First page"
          >
            <ChevronsLeft size={14} />
          </button>
          <button
            type="button"
            className="ts-page-btn"
            disabled={safePage <= 1}
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            aria-label="Previous page"
          >
            <ChevronLeft size={14} />
          </button>
          {pageNumbers.map((num) => (
            <button
              key={num}
              type="button"
              className={`ts-page-btn ${num === safePage ? 'active' : ''}`}
              onClick={() => setCurrentPage(num)}
            >
              {num}
            </button>
          ))}
          <button
            type="button"
            className="ts-page-btn"
            disabled={safePage >= totalPages}
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            aria-label="Next page"
          >
            <ChevronRight size={14} />
          </button>
          <button
            type="button"
            className="ts-page-btn"
            disabled={safePage >= totalPages}
            onClick={() => setCurrentPage(totalPages)}
            aria-label="Last page"
          >
            <ChevronsRight size={14} />
          </button>
        </div>

        <div className="ts-rows-per-page">
          <span>Rows per page</span>
          <select
            aria-label="Rows per page"
            value={rowsPerPage}
            onChange={(e) => {
              setCurrentPage(1)
              setRowsPerPage(Number(e.target.value))
            }}
          >
            <option value={10}>10</option>
            <option value={20}>20</option>
            <option value={50}>50</option>
            <option value={-1}>All</option>
          </select>
        </div>
      </div>
    </>
  )
}

function FacultyTimesheetView() {
  const [initialNow] = useState(() => new Date())
  const [viewMode, setViewMode] = useState<ViewMode>('month')
  const [anchorDate, setAnchorDate] = useState<string>(() => toIsoDate(new Date()))
  const [selectedMonth, setSelectedMonth] = useState<number>(() => new Date().getMonth() + 1)
  const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getFullYear())

  const [sortBy, setSortBy] = useState<DetailSortField>('date')
  const [sortDir, setSortDir] = useState<SortDir>('asc')
  const [includeNonWorking, setIncludeNonWorking] = useState<boolean>(true)

  const [data, setData] = useState<TimesheetResponse | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'xlsx' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState<number>(0)

  const buildParams = useCallback(() => {
    const params: Record<string, string | number | boolean> = {
      view_mode: viewMode,
      sort_by: sortBy,
      sort_dir: sortDir,
      include_non_working: includeNonWorking,
    }
    if (viewMode === 'month') {
      params.month = selectedMonth
      params.year = selectedYear
    } else {
      params.target_date = anchorDate
    }
    return params
  }, [viewMode, sortBy, sortDir, includeNonWorking, selectedMonth, selectedYear, anchorDate])

  useEffect(() => {
    let active = true
    api
      .get<TimesheetResponse>('/timesheet/mine', { params: buildParams() })
      .then((res) => {
        if (!active) return
        setData(res.data)
        setError(null)
      })
      .catch((err) => {
        if (!active) return
        setError(errorMessage(err))
      })
      .finally(() => {
        if (!active) return
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [buildParams, reloadKey])

  const handlePrevPeriod = () => {
    setLoading(true)
    if (viewMode === 'month') {
      if (selectedMonth === 1) {
        setSelectedMonth(12)
        setSelectedYear((y) => y - 1)
      } else {
        setSelectedMonth((m) => m - 1)
      }
      return
    }
    const d = parseIsoDate(anchorDate)
    d.setDate(d.getDate() - (viewMode === 'weekly' ? 7 : 1))
    setAnchorDate(toIsoDate(d))
  }

  const handleNextPeriod = () => {
    setLoading(true)
    if (viewMode === 'month') {
      if (selectedMonth === 12) {
        setSelectedMonth(1)
        setSelectedYear((y) => y + 1)
      } else {
        setSelectedMonth((m) => m + 1)
      }
      return
    }
    const d = parseIsoDate(anchorDate)
    d.setDate(d.getDate() + (viewMode === 'weekly' ? 7 : 1))
    setAnchorDate(toIsoDate(d))
  }

  const handleModeChange = (nextMode: ViewMode) => {
    setLoading(true)
    setViewMode(nextMode)
    if (nextMode === 'month') {
      const d = parseIsoDate(anchorDate)
      setSelectedMonth(d.getMonth() + 1)
      setSelectedYear(d.getFullYear())
    } else if (viewMode === 'month') {
      const targetDay = Math.min(initialNow.getDate(), new Date(selectedYear, selectedMonth, 0).getDate())
      const isCurrentMonth = selectedYear === initialNow.getFullYear() && selectedMonth === initialNow.getMonth() + 1
      const d = new Date(selectedYear, selectedMonth - 1, isCurrentMonth ? targetDay : 1, 12, 0, 0)
      setAnchorDate(toIsoDate(d))
    }
  }

  const handleSort = (field: DetailSortField) => {
    setLoading(true)
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortBy(field)
      setSortDir('asc')
    }
  }

  const handleExport = async (format: 'pdf' | 'xlsx') => {
    setExportingFormat(format)
    setError(null)
    try {
      const res = await api.get('/timesheet/mine/export', {
        params: { ...buildParams(), format },
        responseType: 'blob',
      })
      const mimeType =
        format === 'pdf'
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      const empId = data?.employee?.employee_id || 'faculty'
      const pStart = data?.period?.start_date || anchorDate
      const pEnd = data?.period?.end_date || anchorDate
      triggerBlobDownload(res.data, mimeType, `timesheet-${empId}-${pStart}-to-${pEnd}.${format}`)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setExportingFormat(null)
    }
  }

  const monthInputValue = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`

  return (
    <div className="ts-page">
      <div className="ts-header">
        <div>
          <h1 className="ts-title">Timesheet</h1>
          <div className="ts-breadcrumb">
            <span>AttendEase</span>
            <span className="ts-crumb-sep">&gt;</span>
            <span>Report</span>
            <span className="ts-crumb-sep">&gt;</span>
            <span className="ts-crumb-active">Timesheet</span>
          </div>
        </div>

        <button
          type="button"
          className="ts-refresh-btn"
          onClick={() => {
            setLoading(true)
            setReloadKey((k) => k + 1)
          }}
          disabled={loading}
          title="Refresh timesheet"
        >
          <RefreshCw size={14} className={loading ? 'admin-spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="ts-error-banner">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* Controls Bar */}
      <section className="ts-controls-bar">
        <div className="ts-controls-left">
          <div className="ts-segmented" role="tablist" aria-label="Timesheet period view">
            {(['daily', 'weekly', 'month'] as ViewMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={viewMode === mode}
                className={`ts-seg-btn ${viewMode === mode ? 'active' : ''}`}
                onClick={() => handleModeChange(mode)}
              >
                {mode === 'daily' ? 'Daily' : mode === 'weekly' ? 'Weekly' : 'Month'}
              </button>
            ))}
          </div>

          <div className="ts-period-nav">
            <button type="button" className="ts-icon-btn" onClick={handlePrevPeriod} aria-label="Previous period">
              <ChevronLeft size={15} />
            </button>
            <label className="ts-period-picker" title="Select period">
              <span className="ts-period-text">{data?.period?.period_label || 'Select period'}</span>
              <Calendar size={14} className="ts-period-cal-icon" />
              {viewMode === 'month' ? (
                <input
                  type="month"
                  className="ts-hidden-picker"
                  value={monthInputValue}
                  onChange={(e) => {
                    if (!e.target.value) return
                    const [yr, mo] = e.target.value.split('-').map(Number)
                    if (yr && mo) {
                      setLoading(true)
                      setSelectedYear(yr)
                      setSelectedMonth(mo)
                    }
                  }}
                />
              ) : (
                <input
                  type="date"
                  className="ts-hidden-picker"
                  value={anchorDate}
                  onChange={(e) => {
                    if (e.target.value) {
                      setLoading(true)
                      setAnchorDate(e.target.value)
                    }
                  }}
                />
              )}
            </label>
            <button type="button" className="ts-icon-btn" onClick={handleNextPeriod} aria-label="Next period">
              <ChevronRight size={15} />
            </button>
          </div>
        </div>

        <div className="ts-controls-right">
          <DownloadDropdown
            onSelectFormat={(fmt) => void handleExport(fmt)}
            exportingFormat={exportingFormat}
            disabled={loading}
          />
          <button
            type="button"
            className={`ts-icon-btn ts-toggle-btn ${includeNonWorking ? 'active' : ''}`}
            onClick={() => {
              setLoading(true)
              setIncludeNonWorking((prev) => !prev)
            }}
            title={includeNonWorking ? 'Showing all days (click to hide weekends & holidays)' : 'Showing work logs only (click to show weekends & holidays)'}
            aria-label="Toggle weekends and holidays visibility"
          >
            <SlidersHorizontal size={16} />
          </button>
        </div>
      </section>

      <TimesheetDetailContent
        data={data}
        loading={loading}
        sortBy={sortBy}
        onSort={handleSort}
      />
    </div>
  )
}

function AdminTimesheetView() {
  const [initialNow] = useState(() => new Date())
  const [viewMode, setViewMode] = useState<ViewMode>('month')
  const [anchorDate, setAnchorDate] = useState<string>(() => toIsoDate(new Date()))
  const [selectedMonth, setSelectedMonth] = useState<number>(() => new Date().getMonth() + 1)
  const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getFullYear())
  const [searchTerm, setSearchTerm] = useState<string>('')
  const [summarySortBy, setSummarySortBy] = useState<SummarySortField>('faculty')
  const [summarySortDir, setSummarySortDir] = useState<SortDir>('asc')

  const [currentPage, setCurrentPage] = useState<number>(1)
  const [rowsPerPage, setRowsPerPage] = useState<number>(10)

  const [summaryData, setSummaryData] = useState<AdminSummaryResponse | null>(null)
  const [summaryLoading, setSummaryLoading] = useState<boolean>(true)
  const [summaryExporting, setSummaryExporting] = useState<'pdf' | 'xlsx' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState<number>(0)

  // Modal state for clicking a faculty row / arrow
  const [modalFacultyId, setModalFacultyId] = useState<number | null>(null)
  const [modalData, setModalData] = useState<TimesheetResponse | null>(null)
  const [modalLoading, setModalLoading] = useState<boolean>(false)
  const [modalSortBy, setModalSortBy] = useState<DetailSortField>('date')
  const [modalSortDir, setModalSortDir] = useState<SortDir>('asc')
  const [modalExporting, setModalExporting] = useState<'pdf' | 'xlsx' | null>(null)

  const buildPeriodParams = useCallback(() => {
    const params: Record<string, string | number | boolean> = {
      view_mode: viewMode,
    }
    if (viewMode === 'month') {
      params.month = selectedMonth
      params.year = selectedYear
    } else {
      params.target_date = anchorDate
    }
    return params
  }, [viewMode, selectedMonth, selectedYear, anchorDate])

  useEffect(() => {
    let active = true
    const params: Record<string, string | number | boolean> = {
      ...buildPeriodParams(),
      sort_by: summarySortBy,
      sort_dir: summarySortDir,
    }
    if (searchTerm.trim()) params.search = searchTerm.trim()

    api
      .get<AdminSummaryResponse>('/admin/timesheet/summary', { params })
      .then((res) => {
        if (!active) return
        setSummaryData(res.data)
        setError(null)
      })
      .catch((err) => {
        if (!active) return
        setError(errorMessage(err))
      })
      .finally(() => {
        if (!active) return
        setSummaryLoading(false)
      })
    return () => {
      active = false
    }
  }, [buildPeriodParams, searchTerm, summarySortBy, summarySortDir, reloadKey])

  useEffect(() => {
    if (modalFacultyId === null) return
    let active = true
    api
      .get<TimesheetResponse>('/admin/timesheet', {
        params: {
          ...buildPeriodParams(),
          faculty_id: modalFacultyId,
          sort_by: modalSortBy,
          sort_dir: modalSortDir,
          include_non_working: true,
        },
      })
      .then((res) => {
        if (!active) return
        setModalData(res.data)
      })
      .catch((err) => {
        if (!active) return
        setError(errorMessage(err))
      })
      .finally(() => {
        if (!active) return
        setModalLoading(false)
      })
    return () => {
      active = false
    }
  }, [modalFacultyId, buildPeriodParams, modalSortBy, modalSortDir])

  const openFacultyModal = (facultyId: number) => {
    setModalData(null)
    setModalLoading(true)
    setModalSortBy('date')
    setModalSortDir('asc')
    setModalFacultyId(facultyId)
  }

  const handlePrevPeriod = () => {
    setCurrentPage(1)
    setSummaryLoading(true)
    if (viewMode === 'month') {
      if (selectedMonth === 1) {
        setSelectedMonth(12)
        setSelectedYear((y) => y - 1)
      } else {
        setSelectedMonth((m) => m - 1)
      }
      return
    }
    const d = parseIsoDate(anchorDate)
    d.setDate(d.getDate() - (viewMode === 'weekly' ? 7 : 1))
    setAnchorDate(toIsoDate(d))
  }

  const handleNextPeriod = () => {
    setCurrentPage(1)
    setSummaryLoading(true)
    if (viewMode === 'month') {
      if (selectedMonth === 12) {
        setSelectedMonth(1)
        setSelectedYear((y) => y + 1)
      } else {
        setSelectedMonth((m) => m + 1)
      }
      return
    }
    const d = parseIsoDate(anchorDate)
    d.setDate(d.getDate() + (viewMode === 'weekly' ? 7 : 1))
    setAnchorDate(toIsoDate(d))
  }

  const handleModeChange = (nextMode: ViewMode) => {
    setCurrentPage(1)
    setSummaryLoading(true)
    setViewMode(nextMode)
    if (nextMode === 'month') {
      const d = parseIsoDate(anchorDate)
      setSelectedMonth(d.getMonth() + 1)
      setSelectedYear(d.getFullYear())
    } else if (viewMode === 'month') {
      const targetDay = Math.min(initialNow.getDate(), new Date(selectedYear, selectedMonth, 0).getDate())
      const isCurrentMonth = selectedYear === initialNow.getFullYear() && selectedMonth === initialNow.getMonth() + 1
      const d = new Date(selectedYear, selectedMonth - 1, isCurrentMonth ? targetDay : 1, 12, 0, 0)
      setAnchorDate(toIsoDate(d))
    }
  }

  const handleSummarySort = (field: SummarySortField) => {
    setCurrentPage(1)
    setSummaryLoading(true)
    if (summarySortBy === field) {
      setSummarySortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSummarySortBy(field)
      setSummarySortDir('asc')
    }
  }

  const handleSummaryExport = async (format: 'pdf' | 'xlsx') => {
    setSummaryExporting(format)
    setError(null)
    try {
      const params: Record<string, string | number | boolean> = {
        ...buildPeriodParams(),
        sort_by: summarySortBy,
        sort_dir: summarySortDir,
        format,
      }
      if (searchTerm.trim()) params.search = searchTerm.trim()
      const res = await api.get('/admin/timesheet/summary/export', {
        params,
        responseType: 'blob',
      })
      const mimeType =
        format === 'pdf'
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      const pStart = summaryData?.period?.start_date || anchorDate
      const pEnd = summaryData?.period?.end_date || anchorDate
      triggerBlobDownload(res.data, mimeType, `faculty-timesheet-summary-${pStart}-to-${pEnd}.${format}`)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSummaryExporting(null)
    }
  }

  const handleModalExport = async (format: 'pdf' | 'xlsx') => {
    if (modalFacultyId === null) return
    setModalExporting(format)
    setError(null)
    try {
      const res = await api.get('/admin/timesheet/export', {
        params: {
          ...buildPeriodParams(),
          faculty_id: modalFacultyId,
          sort_by: modalSortBy,
          sort_dir: modalSortDir,
          include_non_working: true,
          format,
        },
        responseType: 'blob',
      })
      const mimeType =
        format === 'pdf'
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      const empId = modalData?.employee?.employee_id || String(modalFacultyId)
      const pStart = modalData?.period?.start_date || anchorDate
      const pEnd = modalData?.period?.end_date || anchorDate
      triggerBlobDownload(res.data, mimeType, `timesheet-${empId}-${pStart}-to-${pEnd}.${format}`)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setModalExporting(null)
    }
  }

  const items = useMemo(() => summaryData?.items ?? [], [summaryData])
  const totalItems = items.length
  const effectivePageSize = rowsPerPage === -1 ? Math.max(1, totalItems) : rowsPerPage
  const totalPages = Math.max(1, Math.ceil(totalItems / effectivePageSize))
  const safePage = Math.min(currentPage, totalPages)

  const paginatedItems = useMemo(() => {
    if (rowsPerPage === -1) return items
    const start = (safePage - 1) * rowsPerPage
    return items.slice(start, start + rowsPerPage)
  }, [items, rowsPerPage, safePage])

  const showingFrom = totalItems === 0 ? 0 : (safePage - 1) * effectivePageSize + 1
  const showingTo = totalItems === 0 ? 0 : Math.min(totalItems, safePage * effectivePageSize)

  const pageNumbers = useMemo(() => {
    const pages: number[] = []
    const maxButtons = 5
    let start = Math.max(1, safePage - 2)
    const end = Math.min(totalPages, start + maxButtons - 1)
    start = Math.max(1, end - maxButtons + 1)
    for (let i = start; i <= end; i++) pages.push(i)
    return pages
  }, [safePage, totalPages])

  const monthInputValue = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`
  const sum = summaryData?.summary

  return (
    <div className="ts-page">
      {/* Page Header & Breadcrumb */}
      <div className="ts-header">
        <div>
          <h1 className="ts-title">Timesheet</h1>
          <div className="ts-breadcrumb">
            <span>AttendEase</span>
            <span className="ts-crumb-sep">&gt;</span>
            <span>Report</span>
            <span className="ts-crumb-sep">&gt;</span>
            <span className="ts-crumb-active">Timesheet</span>
          </div>
        </div>

        <button
          type="button"
          className="ts-refresh-btn"
          onClick={() => {
            setSummaryLoading(true)
            setReloadKey((k) => k + 1)
          }}
          disabled={summaryLoading}
          title="Refresh faculty timesheets"
        >
          <RefreshCw size={14} className={summaryLoading ? 'admin-spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="ts-error-banner">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* Controls Bar matching Screenshot 1 */}
      <section className="ts-controls-bar">
        <div className="ts-controls-left">
          <div className="ts-segmented" role="tablist" aria-label="Timesheet period view">
            {(['daily', 'weekly', 'month'] as ViewMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={viewMode === mode}
                className={`ts-seg-btn ${viewMode === mode ? 'active' : ''}`}
                onClick={() => handleModeChange(mode)}
              >
                {mode === 'daily' ? 'Daily' : mode === 'weekly' ? 'Weekly' : 'Month'}
              </button>
            ))}
          </div>

          <div className="ts-period-nav">
            <button type="button" className="ts-icon-btn" onClick={handlePrevPeriod} aria-label="Previous period">
              <ChevronLeft size={15} />
            </button>
            <label className="ts-period-picker" title="Select period">
              <span className="ts-period-text">{summaryData?.period?.period_label || 'Select period'}</span>
              <Calendar size={14} className="ts-period-cal-icon" />
              {viewMode === 'month' ? (
                <input
                  type="month"
                  className="ts-hidden-picker"
                  value={monthInputValue}
                  onChange={(e) => {
                    if (!e.target.value) return
                    const [yr, mo] = e.target.value.split('-').map(Number)
                    if (yr && mo) {
                      setCurrentPage(1)
                      setSummaryLoading(true)
                      setSelectedYear(yr)
                      setSelectedMonth(mo)
                    }
                  }}
                />
              ) : (
                <input
                  type="date"
                  className="ts-hidden-picker"
                  value={anchorDate}
                  onChange={(e) => {
                    if (e.target.value) {
                      setCurrentPage(1)
                      setSummaryLoading(true)
                      setAnchorDate(e.target.value)
                    }
                  }}
                />
              )}
            </label>
            <button type="button" className="ts-icon-btn" onClick={handleNextPeriod} aria-label="Next period">
              <ChevronRight size={15} />
            </button>
          </div>
        </div>

        <div className="ts-controls-right">
          <div className="ts-search-wrap">
            <Search size={14} className="ts-search-icon" />
            <input
              type="text"
              className="ts-search-input"
              placeholder="Search by name or employee ID"
              value={searchTerm}
              onChange={(e) => {
                setCurrentPage(1)
                setSummaryLoading(true)
                setSearchTerm(e.target.value)
              }}
            />
          </div>

          <DownloadDropdown
            onSelectFormat={(fmt) => void handleSummaryExport(fmt)}
            exportingFormat={summaryExporting}
            disabled={summaryLoading}
          />

          <button
            type="button"
            className="ts-icon-btn ts-toggle-btn active"
            onClick={() => {
              setSummaryLoading(true)
              setReloadKey((k) => k + 1)
            }}
            title="All Faculties Overview"
            aria-label="All Faculties Overview"
          >
            <SlidersHorizontal size={16} />
          </button>
        </div>
      </section>

      {/* 4 KPI Summary Cards */}
      <section className="ts-kpi-grid">
        <div className="ts-kpi-card">
          <div className="ts-kpi-left">
            <div className="ts-kpi-icon ts-kpi-icon-blue">
              <Clock3 size={18} />
            </div>
            <div className="ts-kpi-copy">
              <div className="ts-kpi-label">Total Work Hour</div>
            </div>
          </div>
          <div className="ts-kpi-val">{sum?.total_work_hours ?? 0} h</div>
        </div>

        <div className="ts-kpi-card">
          <div className="ts-kpi-left">
            <div className="ts-kpi-icon ts-kpi-icon-amber">
              <CalendarX2 size={18} />
            </div>
            <div className="ts-kpi-copy">
              <div className="ts-kpi-label">Leave &amp; Absence</div>
            </div>
          </div>
          <div className="ts-kpi-val">{sum?.total_leave_days ?? 0} d</div>
        </div>

        <div className="ts-kpi-card">
          <div className="ts-kpi-left">
            <div className="ts-kpi-icon ts-kpi-icon-pink">
              <Star size={18} />
            </div>
            <div className="ts-kpi-copy">
              <div className="ts-kpi-label">Public Holiday</div>
            </div>
          </div>
          <div className="ts-kpi-val">{sum?.total_holiday_days ?? 0} d</div>
        </div>

        <div className="ts-kpi-card">
          <div className="ts-kpi-left">
            <div className="ts-kpi-icon ts-kpi-icon-solid">
              <CheckSquare size={18} />
            </div>
            <div className="ts-kpi-copy">
              <div className="ts-kpi-label">Total Accounted Hours</div>
            </div>
          </div>
          <div className="ts-kpi-val">{sum?.total_accounted_hours ?? 0} h</div>
        </div>
      </section>

      {/* All Faculties Summary Table */}
      <section className="ts-table-card">
        <div className="ts-table-scroll">
          <table className="ts-table ts-admin-summary-table">
            <thead>
              <tr>
                <th>
                  <button type="button" className="ts-sort-header" onClick={() => handleSummarySort('faculty')}>
                    <span>FACULTY</span>
                    <ArrowUpDown size={12} className={summarySortBy === 'faculty' ? 'ts-sort-active' : ''} />
                  </button>
                </th>
                <th>
                  <button type="button" className="ts-sort-header" onClick={() => handleSummarySort('department')}>
                    <span>DEPARTMENT</span>
                    <ArrowUpDown size={12} className={summarySortBy === 'department' ? 'ts-sort-active' : ''} />
                  </button>
                </th>
                <th>
                  <button type="button" className="ts-sort-header" onClick={() => handleSummarySort('work_hours')}>
                    <span>WORK HOURS</span>
                    <ArrowUpDown size={12} className={summarySortBy === 'work_hours' ? 'ts-sort-active' : ''} />
                  </button>
                </th>
                <th>
                  <button type="button" className="ts-sort-header" onClick={() => handleSummarySort('leave_days')}>
                    <span>LEAVE DAYS</span>
                    <ArrowUpDown size={12} className={summarySortBy === 'leave_days' ? 'ts-sort-active' : ''} />
                  </button>
                </th>
                <th>
                  <button type="button" className="ts-sort-header" onClick={() => handleSummarySort('holidays')}>
                    <span>HOLIDAYS</span>
                    <ArrowUpDown size={12} className={summarySortBy === 'holidays' ? 'ts-sort-active' : ''} />
                  </button>
                </th>
                <th>
                  <button type="button" className="ts-sort-header" onClick={() => handleSummarySort('accounted_hours')}>
                    <span>ACCOUNTED HRS</span>
                    <ArrowUpDown size={12} className={summarySortBy === 'accounted_hours' ? 'ts-sort-active' : ''} />
                  </button>
                </th>
                <th>
                  <button type="button" className="ts-sort-header" onClick={() => handleSummarySort('days_worked')}>
                    <span>DAYS WORKED</span>
                    <ArrowUpDown size={12} className={summarySortBy === 'days_worked' ? 'ts-sort-active' : ''} />
                  </button>
                </th>
                <th>
                  <button type="button" className="ts-sort-header" onClick={() => handleSummarySort('avg_hours_per_day')}>
                    <span>AVG HOURS / DAY</span>
                    <ArrowUpDown size={12} className={summarySortBy === 'avg_hours_per_day' ? 'ts-sort-active' : ''} />
                  </button>
                </th>
                <th>
                  <button type="button" className="ts-sort-header" onClick={() => handleSummarySort('tasks_logged')}>
                    <span>SESSIONS LOGGED</span>
                    <ArrowUpDown size={12} className={summarySortBy === 'tasks_logged' ? 'ts-sort-active' : ''} />
                  </button>
                </th>
                <th>
                  <button type="button" className="ts-sort-header" onClick={() => handleSummarySort('last_log_date')}>
                    <span>LAST LOG DATE</span>
                    <ArrowUpDown size={12} className={summarySortBy === 'last_log_date' ? 'ts-sort-active' : ''} />
                  </button>
                </th>
                <th aria-label="Details" />
              </tr>
            </thead>
            <tbody>
              {summaryLoading && !summaryData ? (
                <tr>
                  <td colSpan={11} className="ts-empty-cell">
                    Loading faculty timesheets...
                  </td>
                </tr>
              ) : paginatedItems.length === 0 ? (
                <tr>
                  <td colSpan={11} className="ts-empty-cell">
                    No faculty timesheets found for {summaryData?.period?.period_label || 'this period'}.
                  </td>
                </tr>
              ) : (
                paginatedItems.map((item) => (
                  <tr
                    key={item.faculty_id}
                    className="ts-admin-row"
                    onClick={() => openFacultyModal(item.faculty_id)}
                  >
                    <td>
                      <div className="ts-fac-name">{item.full_name}</div>
                      <div className="ts-fac-id">{item.employee_id}</div>
                    </td>
                    <td>{item.department_name}</td>
                    <td className="ts-num-strong">{item.work_hours.toFixed(1)}</td>
                    <td className={item.leave_days > 0 ? 'ts-num-strong' : 'ts-num-muted'}>
                      {item.leave_days}
                    </td>
                    <td>{item.holidays}</td>
                    <td className="ts-num-bold">{item.accounted_hours.toFixed(1)}</td>
                    <td>
                      {item.days_worked} / {item.working_days}
                    </td>
                    <td>{item.avg_hours_per_day.toFixed(1)}</td>
                    <td>{item.tasks_logged}</td>
                    <td>{item.last_log_date}</td>
                    <td className="ts-arrow-cell">
                      <button
                        type="button"
                        className="ts-row-arrow-btn"
                        aria-label={`View timesheet for ${item.full_name}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          openFacultyModal(item.faculty_id)
                        }}
                      >
                        <ChevronRight size={16} />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {paginatedItems.length > 0 && sum && (
              <tfoot>
                <tr className="ts-admin-footer-row">
                  <td colSpan={2} className="ts-admin-footer-label">
                    TOTAL FOR {sum.faculty_count} {sum.faculty_count === 1 ? 'FACULTY' : 'FACULTIES'}
                  </td>
                  <td>{sum.total_work_hours.toFixed(1)}</td>
                  <td>{sum.total_leave_days}</td>
                  <td>{sum.total_holiday_days}</td>
                  <td>{sum.total_accounted_hours.toFixed(1)}</td>
                  <td>
                    {sum.total_days_worked} / {sum.total_working_days}
                  </td>
                  <td>{sum.overall_avg_hours_per_day.toFixed(1)}</td>
                  <td>{sum.total_tasks_logged}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>

      {/* Bottom Pagination Bar */}
      <div className="ts-pagination-bar">
        <div className="ts-showing-text">
          Showing {showingFrom} to {showingTo} of {totalItems}
        </div>

        <div className="ts-page-controls">
          <button
            type="button"
            className="ts-page-btn"
            disabled={safePage <= 1}
            onClick={() => setCurrentPage(1)}
            aria-label="First page"
          >
            <ChevronsLeft size={14} />
          </button>
          <button
            type="button"
            className="ts-page-btn"
            disabled={safePage <= 1}
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            aria-label="Previous page"
          >
            <ChevronLeft size={14} />
          </button>
          {pageNumbers.map((num) => (
            <button
              key={num}
              type="button"
              className={`ts-page-btn ${num === safePage ? 'active' : ''}`}
              onClick={() => setCurrentPage(num)}
            >
              {num}
            </button>
          ))}
          <button
            type="button"
            className="ts-page-btn"
            disabled={safePage >= totalPages}
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            aria-label="Next page"
          >
            <ChevronRight size={14} />
          </button>
          <button
            type="button"
            className="ts-page-btn"
            disabled={safePage >= totalPages}
            onClick={() => setCurrentPage(totalPages)}
            aria-label="Last page"
          >
            <ChevronsRight size={14} />
          </button>
        </div>

        <div className="ts-rows-per-page">
          <span>Rows per page</span>
          <select
            aria-label="Rows per page"
            value={rowsPerPage}
            onChange={(e) => {
              setCurrentPage(1)
              setRowsPerPage(Number(e.target.value))
            }}
          >
            <option value={10}>10</option>
            <option value={20}>20</option>
            <option value={50}>50</option>
            <option value={-1}>All</option>
          </select>
        </div>
      </div>

      {/* Screenshot 2: Faculty Detail Modal */}
      {modalFacultyId !== null && (
        <div
          className="ts-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Faculty timesheet details"
          onClick={() => setModalFacultyId(null)}
        >
          <div className="ts-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="ts-modal-header">
              <h2 className="ts-modal-title">Faculty timesheet</h2>
              <div className="ts-modal-actions">
                <DownloadDropdown
                  showLabel
                  onSelectFormat={(fmt) => void handleModalExport(fmt)}
                  exportingFormat={modalExporting}
                  disabled={modalLoading || !modalData}
                />
                <button
                  type="button"
                  className="ts-modal-close-btn"
                  onClick={() => setModalFacultyId(null)}
                  aria-label="Close modal"
                >
                  <X size={17} />
                </button>
              </div>
            </div>

            <div className="ts-modal-body">
              <TimesheetDetailContent
                data={modalData}
                loading={modalLoading}
                sortBy={modalSortBy}
                onSort={(field) => {
                  setModalLoading(true)
                  if (modalSortBy === field) {
                    setModalSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
                  } else {
                    setModalSortBy(field)
                    setModalSortDir('asc')
                  }
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export function TimesheetPage({ isAdmin = false }: { isAdmin?: boolean }) {
  return isAdmin ? <AdminTimesheetView /> : <FacultyTimesheetView />
}

export default TimesheetPage
