import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  ArrowUpDown,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  Coffee,
  Download,
  FileText,
  Gauge,
  Globe,
  Image as ImageIcon,
  LogIn,
  MapPin,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Smartphone,
  User as UserIcon,
  X,
} from 'lucide-react'
import { api, errorMessage, fetchJson } from './api'
import type { User } from './App'
import { FacultyCorrectionsPage } from './FacultyCorrectionsPage'
import { AttendanceCorrectionsPage } from './AttendanceCorrectionsPage'

export interface TimelineStep {
  step: number
  type: 'punch_in' | 'break' | 'punch_out'
  label: string
  time_display: string
  badge: string
  badge_tone: 'success' | 'warning' | 'danger' | 'info'
  location: string
  location_sub: string
  method: string
  device: string
  face_verified: boolean
  gps_verified: boolean
}

export interface DailyAttendanceRow {
  id: string
  record_id: number | null
  faculty_id: number
  employee_id: string
  full_name: string
  designation: string
  department_name: string | null
  initials: string
  is_online: boolean
  date: string
  date_display: string
  day_name: string
  timezone: string
  timezone_abbr: string
  punch_in_time: string | null
  punch_out_time: string | null
  punch_in_display: string | null
  punch_out_display: string | null
  status: string
  is_late: boolean
  late_by_minutes: number
  is_early_departure: boolean
  early_by_minutes: number
  overtime_minutes: number
  total_break_minutes: number
  break_quota_minutes: number
  total_working_minutes: number
  required_minutes: number
  is_manual_override: boolean
  lectures_summary: string | null
  timeline: TimelineStep[]
}

interface DepartmentOption {
  id: number
  name: string
  code: string
}

function formatDuration(mins: number): string {
  if (!mins || mins <= 0) return '-'
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h > 0 && m > 0) return `${h}h ${m}min`
  if (h > 0) return `${h}h`
  return `${m}m`
}

function formatReqHours(mins: number): string {
  if (!mins || mins <= 0) return '8h'
  const hrs = mins / 60
  return Number.isInteger(hrs) ? `${hrs}h` : `${hrs.toFixed(1)}h`
}

export function DailyAttendanceModule({
  mode,
  user,
}: {
  mode: 'user' | 'admin'
  user: User
}) {
  const [startDate, setStartDate] = useState<string>(() => {
    const d = new Date()
    d.setDate(d.getDate() - 30)
    return d.toISOString().slice(0, 10)
  })
  const [endDate, setEndDate] = useState<string>(() => new Date().toISOString().slice(0, 10))

  const [activeTab, setActiveTab] = useState<'daily' | 'regularization' | 'overtime'>('daily')
  const [rows, setRows] = useState<DailyAttendanceRow[]>([])
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string>('')

  const [searchInput, setSearchInput] = useState<string>('')
  const [appliedSearch, setAppliedSearch] = useState<string>('')
  const [showFilters, setShowFilters] = useState<boolean>(false)
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [deptFilter, setDeptFilter] = useState<string>('all')
  const [departments, setDepartments] = useState<DepartmentOption[]>([])

  const [sortAsc, setSortAsc] = useState<boolean | null>(null)
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({})
  const [page, setPage] = useState<number>(1)
  const [pageSize, setPageSize] = useState<number>(10)
  const [detailModal, setDetailModal] = useState<{ row: DailyAttendanceRow; step: TimelineStep } | null>(null)

  useEffect(() => {
    if (mode === 'admin') {
      fetchJson<{ items: DepartmentOption[] }>('/admin/academic/departments')
        .then((res) => setDepartments(res.items || []))
        .catch(() => {})
    }
  }, [mode])

  const loadRows = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const endpoint = mode === 'admin' ? '/admin/attendance/daily' : '/attendance/daily'
      const params: Record<string, string> = {
        start_date: startDate,
        end_date: endDate,
        status_filter: statusFilter,
      }
      if (appliedSearch.trim()) params.search = appliedSearch.trim()
      if (mode === 'admin' && deptFilter !== 'all') params.department_id = deptFilter

      const res = await api.get<{ items: DailyAttendanceRow[]; total: number }>(endpoint, { params })
      const loaded = res.data.items || []
      setRows(loaded)
      setPage(1)
      if (loaded.length > 0) {
        setExpandedIds((prev) => (Object.keys(prev).length === 0 ? { [loaded[0].id]: true } : prev))
      }
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [mode, startDate, endDate, statusFilter, appliedSearch, deptFilter])

  useEffect(() => {
    if (activeTab !== 'regularization') {
      void loadRows()
    }
  }, [activeTab, loadRows])

  const filteredRows = useMemo(() => {
    const base = activeTab === 'overtime' ? rows.filter((r) => r.overtime_minutes > 0) : rows
    if (sortAsc === null) return base
    return [...base].sort((a, b) =>
      sortAsc ? a.full_name.localeCompare(b.full_name) : b.full_name.localeCompare(a.full_name)
    )
  }, [rows, activeTab, sortAsc])

  const totalCount = filteredRows.length
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))
  const safePage = Math.min(page, totalPages)
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filteredRows.slice(start, start + pageSize)
  }, [filteredRows, safePage, pageSize])

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setAppliedSearch(searchInput)
  }

  const handleExportCsv = async () => {
    try {
      const res = await api.get('/admin/attendance/export', {
        params: { report_date: endDate },
        responseType: 'blob',
      })
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'text/csv;charset=utf-8;' }))
      const link = document.createElement('a')
      link.href = url
      link.setAttribute('download', `attendance_${startDate}_to_${endDate}.csv`)
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const startIndex = totalCount === 0 ? 0 : (safePage - 1) * pageSize + 1
  const endIndex = Math.min(safePage * pageSize, totalCount)

  return (
    <div className="daily-att-page">
      {/* Header Row */}
      <div className="daily-att-header">
        <div>
          <h1>Attendance</h1>
          <div className="daily-att-breadcrumb">
            <span>AttendEase</span>
            <span>&rsaquo;</span>
            {mode === 'admin' && (
              <>
                <span>Reports</span>
                <span>&rsaquo;</span>
              </>
            )}
            <strong>Attendance</strong>
          </div>
        </div>

        {/* Top-right Pill Switcher */}
        <div className="daily-att-pill-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'daily'}
            className={`daily-att-pill-tab ${activeTab === 'daily' ? 'active' : ''}`}
            onClick={() => setActiveTab('daily')}
          >
            <Calendar size={14} />
            <span>Daily Attendance</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'regularization'}
            className={`daily-att-pill-tab ${activeTab === 'regularization' ? 'active' : ''}`}
            onClick={() => setActiveTab('regularization')}
          >
            <FileText size={14} />
            <span>Regularization Requests</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'overtime'}
            className={`daily-att-pill-tab ${activeTab === 'overtime' ? 'active' : ''}`}
            onClick={() => setActiveTab('overtime')}
          >
            <Clock size={14} />
            <span>Overtime Approvals</span>
          </button>
        </div>
      </div>

      {activeTab === 'regularization' ? (
        mode === 'admin' ? (
          <AttendanceCorrectionsPage />
        ) : (
          <FacultyCorrectionsPage user={user} />
        )
      ) : (
        <>
          {/* Search & Filter Row */}
          <div className="daily-att-toolbar">
            <form className="daily-att-search-wrap" onSubmit={handleSearchSubmit}>
              <span className="daily-att-search-label">SEARCH</span>
              <div className="daily-att-search-row">
                <input
                  type="text"
                  className="daily-att-search-input"
                  placeholder={
                    mode === 'admin'
                      ? 'Search by employee name or designation...'
                      : 'Search by date, lecture, or status...'
                  }
                  value={searchInput}
                  onChange={(e) => {
                    setSearchInput(e.target.value)
                    if (!e.target.value) setAppliedSearch('')
                  }}
                />
                <button type="submit" className="daily-att-icon-btn" title="Search">
                  <Search size={16} />
                </button>
              </div>
            </form>

            <div className="daily-att-toolbar-right">
              {mode === 'admin' && (
                <button
                  type="button"
                  className="button button-secondary button-sm"
                  onClick={handleExportCsv}
                  title="Export CSV"
                >
                  <Download size={14} /> Export
                </button>
              )}
              <button
                type="button"
                className="daily-att-icon-btn"
                onClick={() => setShowFilters((v) => !v)}
                title="Toggle filters"
                aria-expanded={showFilters}
              >
                <SlidersHorizontal size={16} />
              </button>
            </div>
          </div>

          {/* Expandable Filter Panel */}
          {showFilters && (
            <div className="daily-att-filter-bar">
              <label>
                <span>From</span>
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </label>
              <label>
                <span>To</span>
                <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </label>
              <label>
                <span>Status</span>
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="all">All Statuses</option>
                  <option value="present">Present</option>
                  <option value="punched_out">Punched Out</option>
                  <option value="late">Late</option>
                  <option value="half_day">Half Day</option>
                  <option value="on_break">On Break</option>
                </select>
              </label>
              {mode === 'admin' && (
                <label>
                  <span>Department</span>
                  <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)}>
                    <option value="all">All Departments</option>
                    {departments.map((d) => (
                      <option key={d.id} value={String(d.id)}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button type="button" className="button button-secondary button-sm" onClick={() => void loadRows()}>
                <RefreshCw size={13} className={loading ? 'admin-spin' : ''} /> Refresh
              </button>
            </div>
          )}

          {error && (
            <div className="banner banner-error mb-4">
              <AlertCircle size={18} />
              <div>{error}</div>
            </div>
          )}

          {/* Main Attendance Table Card */}
          <div className="daily-att-card">
            <div className="table-scroll">
              <table className="daily-att-table">
                <thead>
                  <tr>
                    <th>
                      <span className="daily-att-th">
                        <Calendar size={13} className="th-icon-blue" /> DATE &amp; DAY
                      </span>
                    </th>
                    <th>
                      <button
                        type="button"
                        className="daily-att-th-btn"
                        onClick={() => setSortAsc((prev) => (prev === null ? true : !prev))}
                      >
                        <UserIcon size={13} className="th-icon-purple" />
                        <span>EMPLOYEE</span>
                        <ArrowUpDown size={12} />
                      </button>
                    </th>
                    <th>
                      <span className="daily-att-th">
                        <LogIn size={13} className="th-icon-green" /> PUNCH IN / OUT (SHIFT ZONE)
                      </span>
                    </th>
                    <th>
                      <span className="daily-att-th">
                        <Coffee size={13} className="th-icon-amber" /> TOTAL BREAK TIME
                      </span>
                    </th>
                    <th>
                      <span className="daily-att-th">
                        <Clock size={13} className="th-icon-blue" /> TOTAL WORK TIME
                      </span>
                    </th>
                    <th>
                      <span className="daily-att-th">
                        <Gauge size={13} className="th-icon-purple" /> TOTAL HOURS
                      </span>
                    </th>
                    <th style={{ width: 52 }} />
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="daily-att-empty">
                        <RefreshCw size={18} className="admin-spin" /> Loading daily attendance...
                      </td>
                    </tr>
                  ) : paginatedRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="daily-att-empty">
                        {activeTab === 'overtime'
                          ? 'No overtime records found in this date range.'
                          : 'No attendance records found for the selected period.'}
                      </td>
                    </tr>
                  ) : (
                    paginatedRows.map((row) => {
                      const isExpanded = Boolean(expandedIds[row.id])
                      return (
                        <React.Fragment key={row.id}>
                          <tr
                            className={`daily-att-row ${isExpanded ? 'daily-att-row-expanded' : ''}`}
                            onClick={() => toggleExpand(row.id)}
                          >
                            {/* DATE & DAY */}
                            <td>
                              <div className="daily-att-date">{row.date_display}</div>
                              <div className="daily-att-sub">{row.day_name}</div>
                            </td>

                            {/* EMPLOYEE */}
                            <td>
                              <div className="daily-att-emp">
                                <div className="daily-att-avatar">
                                  {row.initials}
                                  <span
                                    className={`daily-att-dot ${row.is_online ? 'online' : ''}`}
                                  />
                                </div>
                                <div>
                                  <div className="daily-att-emp-name">{row.full_name.toUpperCase()}</div>
                                  <div className="daily-att-sub">
                                    {row.designation}
                                    {row.department_name ? ` · ${row.department_name}` : ''}
                                  </div>
                                </div>
                              </div>
                            </td>

                            {/* PUNCH IN / OUT (SHIFT ZONE) */}
                            <td>
                              <div className="daily-att-punch-range">
                                {row.punch_in_time || '--:--:--'} - {row.punch_out_time || 'Active'}
                              </div>
                              <div className="daily-att-tz">
                                <Globe size={12} />
                                <span>
                                  {row.timezone} ({row.timezone_abbr})
                                </span>
                              </div>
                              {(row.is_late || row.is_early_departure) && (
                                <div className="daily-att-badges">
                                  {row.is_late && (
                                    <span className="daily-att-chip chip-late">
                                      Late {row.late_by_minutes}m
                                    </span>
                                  )}
                                  {row.is_early_departure && (
                                    <span className="daily-att-chip chip-early">
                                      Early {row.early_by_minutes > 0 ? `${row.early_by_minutes}m` : ''}
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>

                            {/* TOTAL BREAK TIME */}
                            <td>
                              <div className="daily-att-metric">
                                {row.total_break_minutes > 0 ? `${row.total_break_minutes}m` : '-'}
                              </div>
                              <div className="daily-att-sub">Quota: {row.break_quota_minutes}m</div>
                            </td>

                            {/* TOTAL WORK TIME */}
                            <td>
                              <div className="daily-att-metric">
                                {formatDuration(row.total_working_minutes)}
                              </div>
                              <div className="daily-att-sub">Req: {formatReqHours(row.required_minutes)}</div>
                            </td>

                            {/* TOTAL HOURS */}
                            <td>
                              <div className="daily-att-metric">
                                {formatDuration(row.total_working_minutes)}
                              </div>
                              {row.lectures_summary && (
                                <div className="daily-att-sub" title={row.lectures_summary}>
                                  {row.lectures_summary}
                                </div>
                              )}
                            </td>

                            {/* EXPAND ARROW */}
                            <td className="daily-att-expand-cell">
                              <button
                                type="button"
                                className={`daily-att-expand-btn ${isExpanded ? 'expanded' : ''}`}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  toggleExpand(row.id)
                                }}
                                title={isExpanded ? 'Collapse Timeline' : 'Expand Timeline'}
                                aria-label={isExpanded ? 'Collapse Timeline' : 'Expand Timeline'}
                                aria-expanded={isExpanded}
                              >
                                {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                              </button>
                            </td>
                          </tr>

                          {/* EXPANDED TIMELINE */}
                          {isExpanded && (
                            <tr className="daily-att-timeline-row">
                              <td colSpan={7}>
                                <div className="daily-att-timeline">
                                  {row.timeline.length === 0 ? (
                                    <div className="daily-att-sub" style={{ padding: '6px 12px' }}>
                                      No punch events recorded for this day.
                                    </div>
                                  ) : (
                                    row.timeline.map((step, idx) => (
                                      <div className="daily-att-tl-item" key={`${row.id}-step-${step.step}`}>
                                        <div className="daily-att-tl-rail">
                                          <span className={`daily-att-tl-num tone-${step.type}`}>
                                            {step.step}
                                          </span>
                                          {idx < row.timeline.length - 1 && (
                                            <span className="daily-att-tl-line" />
                                          )}
                                        </div>

                                        <div className="daily-att-tl-card">
                                          <div className="daily-att-tl-left">
                                            <div className="daily-att-tl-clock">
                                              <Clock size={15} />
                                            </div>
                                            <div>
                                              <div className="daily-att-tl-title">{step.label}</div>
                                              <div className="daily-att-sub">{step.time_display}</div>
                                            </div>
                                          </div>

                                          <div className="daily-att-tl-status">
                                            <span className={`daily-att-chip chip-${step.badge_tone}`}>
                                              {step.badge}
                                            </span>
                                          </div>

                                          <div className="daily-att-tl-loc">
                                            <MapPin size={14} className="th-icon-blue" />
                                            <div>
                                              <div className="daily-att-tl-loc-title">{step.location}</div>
                                              <div className="daily-att-sub">{step.location_sub}</div>
                                            </div>
                                          </div>

                                          <div className="daily-att-tl-method">
                                            <Smartphone size={14} className="th-icon-blue" />
                                            <div>
                                              <div className="daily-att-tl-loc-title">{step.method}</div>
                                              <div className="daily-att-sub">{step.device}</div>
                                            </div>
                                          </div>

                                          <button
                                            type="button"
                                            className="daily-att-tl-snap-btn"
                                            onClick={() => setDetailModal({ row, step })}
                                            title="View punch details"
                                            aria-label="View punch details"
                                          >
                                            <ImageIcon size={15} />
                                          </button>
                                        </div>
                                      </div>
                                    ))
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer Pagination */}
            <div className="daily-att-footer">
              <div className="daily-att-sub">
                Showing {startIndex} to {endIndex} of {totalCount}
              </div>

              <div className="daily-att-pagination">
                <button
                  type="button"
                  className="daily-att-page-btn"
                  disabled={safePage <= 1}
                  onClick={() => setPage(1)}
                  aria-label="First page"
                >
                  <ChevronsLeft size={14} />
                </button>
                <button
                  type="button"
                  className="daily-att-page-btn"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous page"
                >
                  <ChevronLeft size={14} />
                </button>
                <button type="button" className="daily-att-page-btn active">
                  {safePage}
                </button>
                <button
                  type="button"
                  className="daily-att-page-btn"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="Next page"
                >
                  <ChevronRight size={14} />
                </button>
                <button
                  type="button"
                  className="daily-att-page-btn"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage(totalPages)}
                  aria-label="Last page"
                >
                  <ChevronsRight size={14} />
                </button>
              </div>

              <select
                className="daily-att-pagesize"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value))
                  setPage(1)
                }}
                aria-label="Rows per page"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
            </div>
          </div>
        </>
      )}

      {/* Punch Verification Details Modal */}
      {detailModal && (
        <div className="modal-backdrop" onClick={() => setDetailModal(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <h3>{detailModal.step.label} Details</h3>
              <button type="button" className="button-icon" onClick={() => setDetailModal(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body space-y-3">
              <div>
                <strong>{detailModal.row.full_name}</strong> ({detailModal.row.employee_id})
                <div className="daily-att-sub">
                  {detailModal.row.date_display} · {detailModal.row.day_name}
                </div>
              </div>
              <div className="daily-att-detail-grid">
                <div>
                  <span className="daily-att-sub">Recorded Time</span>
                  <div>
                    <strong>{detailModal.step.time_display}</strong>
                  </div>
                </div>
                <div>
                  <span className="daily-att-sub">Status</span>
                  <div>
                    <strong>{detailModal.step.badge}</strong>
                  </div>
                </div>
                <div>
                  <span className="daily-att-sub">Location</span>
                  <div>{detailModal.step.location}</div>
                </div>
                <div>
                  <span className="daily-att-sub">Verification</span>
                  <div>
                    {detailModal.step.face_verified ? 'Face Verified' : detailModal.step.method}
                    {detailModal.step.gps_verified ? ' · GPS Verified' : ''}
                  </div>
                </div>
              </div>
              {detailModal.row.lectures_summary && (
                <div>
                  <span className="daily-att-sub">Lectures</span>
                  <div>{detailModal.row.lectures_summary}</div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
