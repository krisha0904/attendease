import { useCallback, useEffect, useMemo, useState } from 'react'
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
  FileSpreadsheet,
  FileText,
  RefreshCw,
  SlidersHorizontal,
  Star,
} from 'lucide-react'
import { api, errorMessage } from './api'

type ViewMode = 'daily' | 'weekly' | 'month'
type SortField = 'date' | 'project' | 'task_category'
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

interface FacultyOption {
  id: number
  full_name: string
  employee_id: string
  department_name: string
  designation: string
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
  faculty_options?: FacultyOption[]
}

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0)
}

export function TimesheetPage({ isAdmin = false }: { isAdmin?: boolean }) {
  const [initialNow] = useState(() => new Date())
  const [viewMode, setViewMode] = useState<ViewMode>('month')
  const [anchorDate, setAnchorDate] = useState<string>(() => toIsoDate(new Date()))
  const [selectedMonth, setSelectedMonth] = useState<number>(() => new Date().getMonth() + 1)
  const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getFullYear())
  const [selectedFacultyId, setSelectedFacultyId] = useState<number | null>(null)

  const [sortBy, setSortBy] = useState<SortField>('date')
  const [sortDir, setSortDir] = useState<SortDir>('asc')
  const [includeNonWorking, setIncludeNonWorking] = useState<boolean>(true)

  const [currentPage, setCurrentPage] = useState<number>(1)
  const [rowsPerPage, setRowsPerPage] = useState<number>(10)

  const [data, setData] = useState<TimesheetResponse | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [exportingFormat, setExportingFormat] = useState<'xlsx' | 'pdf' | null>(null)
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
    if (isAdmin && selectedFacultyId !== null) {
      params.faculty_id = selectedFacultyId
    }
    return params
  }, [viewMode, sortBy, sortDir, includeNonWorking, selectedMonth, selectedYear, anchorDate, isAdmin, selectedFacultyId])

  useEffect(() => {
    let active = true
    const endpoint = isAdmin ? '/admin/timesheet' : '/timesheet/mine'
    api
      .get<TimesheetResponse>(endpoint, { params: buildParams() })
      .then((res) => {
        if (!active) return
        setData(res.data)
        setError(null)
        if (isAdmin && selectedFacultyId === null && res.data.employee?.id) {
          setSelectedFacultyId(res.data.employee.id)
        }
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
  }, [isAdmin, buildParams, selectedFacultyId, reloadKey])

  const triggerRefresh = () => {
    setLoading(true)
    setReloadKey((k) => k + 1)
  }

  const handlePrevPeriod = () => {
    setCurrentPage(1)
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
    setCurrentPage(1)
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
    setCurrentPage(1)
    setLoading(true)
    setViewMode(nextMode)
    if (nextMode === 'month') {
      const d = parseIsoDate(anchorDate)
      setSelectedMonth(d.getMonth() + 1)
      setSelectedYear(d.getFullYear())
    } else if (viewMode === 'month') {
      const targetDay = Math.min(
        initialNow.getDate(),
        new Date(selectedYear, selectedMonth, 0).getDate()
      )
      const isCurrentMonth = selectedYear === initialNow.getFullYear() && selectedMonth === initialNow.getMonth() + 1
      const d = new Date(selectedYear, selectedMonth - 1, isCurrentMonth ? targetDay : 1, 12, 0, 0)
      setAnchorDate(toIsoDate(d))
    }
  }

  const handleSort = (field: SortField) => {
    setCurrentPage(1)
    setLoading(true)
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortBy(field)
      setSortDir('asc')
    }
  }

  const handleExport = async (format: 'xlsx' | 'pdf') => {
    setExportingFormat(format)
    setError(null)
    try {
      const endpoint = isAdmin ? '/admin/timesheet/export' : '/timesheet/mine/export'
      const res = await api.get(endpoint, {
        params: { ...buildParams(), format },
        responseType: 'blob',
      })
      const mimeType =
        format === 'pdf'
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      const blob = new Blob([res.data], { type: mimeType })
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      const empId = data?.employee?.employee_id || 'faculty'
      const pStart = data?.period?.start_date || anchorDate
      const pEnd = data?.period?.end_date || anchorDate
      link.href = url
      link.setAttribute('download', `timesheet-${empId}-${pStart}-to-${pEnd}.${format}`)
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      window.URL.revokeObjectURL(url)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setExportingFormat(null)
    }
  }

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

  const monthInputValue = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`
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
          onClick={triggerRefresh}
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

      {/* Filter & View Controls */}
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
            <button
              type="button"
              className="ts-icon-btn"
              onClick={handlePrevPeriod}
              aria-label="Previous period"
              title="Previous period"
            >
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
                      setCurrentPage(1)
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
                      setCurrentPage(1)
                      setLoading(true)
                      setAnchorDate(e.target.value)
                    }
                  }}
                />
              )}
            </label>

            <button
              type="button"
              className="ts-icon-btn"
              onClick={handleNextPeriod}
              aria-label="Next period"
              title="Next period"
            >
              <ChevronRight size={15} />
            </button>
          </div>

          {isAdmin && data?.faculty_options && data.faculty_options.length > 0 && (
            <select
              className="ts-faculty-select"
              aria-label="Select faculty member"
              value={selectedFacultyId ?? ''}
              onChange={(e) => {
                setCurrentPage(1)
                setLoading(true)
                setSelectedFacultyId(e.target.value ? Number(e.target.value) : null)
              }}
            >
              {data.faculty_options.map((fac) => (
                <option key={fac.id} value={fac.id}>
                  {fac.full_name} ({fac.employee_id})
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="ts-controls-right">
          <button
            type="button"
            className="ts-download-btn"
            onClick={() => void handleExport('xlsx')}
            disabled={exportingFormat !== null || loading}
            title="Download Timesheet Excel (.xlsx)"
            aria-label="Download Excel"
          >
            <FileSpreadsheet size={15} className="ts-dl-excel-icon" />
            <span>{exportingFormat === 'xlsx' ? 'Exporting...' : 'Excel'}</span>
          </button>

          <button
            type="button"
            className="ts-download-btn"
            onClick={() => void handleExport('pdf')}
            disabled={exportingFormat !== null || loading}
            title="Download Timesheet PDF (.pdf)"
            aria-label="Download PDF"
          >
            <FileText size={15} className="ts-dl-pdf-icon" />
            <span>{exportingFormat === 'pdf' ? 'Exporting...' : 'PDF'}</span>
          </button>

          <button
            type="button"
            className={`ts-icon-btn ts-toggle-btn ${includeNonWorking ? 'active' : ''}`}
            onClick={() => {
              setCurrentPage(1)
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
                  <button type="button" className="ts-sort-header" onClick={() => handleSort('date')}>
                    <span>DATE</span>
                    <ArrowUpDown size={12} className={sortBy === 'date' ? 'ts-sort-active' : ''} />
                  </button>
                </th>
                <th>DAY</th>
                <th>
                  <button type="button" className="ts-sort-header" onClick={() => handleSort('project')}>
                    <span>COURSE / UNIT</span>
                    <ArrowUpDown size={12} className={sortBy === 'project' ? 'ts-sort-active' : ''} />
                  </button>
                </th>
                <th>
                  <button type="button" className="ts-sort-header" onClick={() => handleSort('task_category')}>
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
    </div>
  )
}

export default TimesheetPage
