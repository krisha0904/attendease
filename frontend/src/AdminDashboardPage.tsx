import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  BookOpen,
  Calendar,
  ChevronRight,
  Clock3,
  FileEdit,
  Fingerprint,
  MapPin,
  RefreshCw,
  UserCheck,
  Users,
} from 'lucide-react'
import { errorMessage, fetchJson } from './api'

interface MasterTimetableItem {
  id: number
  day_of_week: number
  day_name: string
  subject: string
  course_name: string | null
  faculty_name: string
  employee_id: string
  room: string
  start_time: string
  end_time: string
  status: string
  is_today: boolean
}

interface NextLectureInfo {
  subject: string
  faculty_name: string
  room: string
  start_time: string
  end_time: string
  day_name: string
  is_today: boolean
}

interface DashboardData {
  date: string
  statistics: {
    total_visiting_faculty: number
    active_faculty: number
    inactive_faculty: number
    present_today: number
    absent_today: number
    faculty_currently_on_campus: number
    late_arrivals: number
    today_scheduled_lectures: number
    completed_lectures: number
    cancelled_lectures: number
    pending_leave_requests: number
    pending_availability_requests: number
    pending_attendance_corrections: number
    pending_biometric_enrollments: number
    pending_additional_lectures?: number
  }
  feeds: {
    next_lecture: NextLectureInfo | null
    master_timetable: MasterTimetableItem[]
    recent_activity: Array<{
      id: number
      faculty_name: string
      employee_id: string
      date: string
      status: string
      punch_in: string
      punch_out: string
      face_verified: boolean
      geofence_verified: boolean
    }>
  }
}

const WEEKDAYS = [
  { idx: 0, short: 'Mon', label: 'Monday' },
  { idx: 1, short: 'Tue', label: 'Tuesday' },
  { idx: 2, short: 'Wed', label: 'Wednesday' },
  { idx: 3, short: 'Thu', label: 'Thursday' },
  { idx: 4, short: 'Fri', label: 'Friday' },
  { idx: 5, short: 'Sat', label: 'Saturday' },
]

function renderSlotBadge(status: string) {
  switch (status) {
    case 'completed':
      return <span className="daily-att-chip chip-success">Completed</span>
    case 'in_progress':
      return <span className="daily-att-chip chip-warning">In Progress</span>
    case 'upcoming':
      return <span className="daily-att-chip chip-info">Upcoming</span>
    case 'elapsed':
      return <span className="daily-att-chip" style={{ background: '#f1f5f9', color: '#64748b' }}>Closed</span>
    default:
      return <span className="daily-att-chip" style={{ background: '#f1f5f9', color: '#475569' }}>Scheduled</span>
  }
}

export function AdminDashboardPage({ onNavigate }: { onNavigate: (page: string) => void }) {
  const [data, setData] = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [selectedDay, setSelectedDay] = useState<number>(() => {
    const wd = (new Date().getDay() + 6) % 7
    return wd < 6 ? wd : 0
  })

  const loadDashboard = async () => {
    try {
      setRefreshing(true)
      const res = await fetchJson<DashboardData>('/admin/dashboard')
      setData(res)
      setError('')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    void loadDashboard()
    const interval = setInterval(() => void loadDashboard(), 60000)
    return () => clearInterval(interval)
  }, [])

  const s = data?.statistics
  const f = data?.feeds
  const nextLecture = f?.next_lecture || null

  const pendingTotal =
    (s?.pending_biometric_enrollments ?? 0) +
    (s?.pending_availability_requests ?? 0) +
    (s?.pending_attendance_corrections ?? 0) +
    (s?.pending_additional_lectures ?? 0)

  const masterTimetable = useMemo(() => f?.master_timetable || [], [f])
  const selectedDayLectures = useMemo(
    () => masterTimetable.filter((item) => item.day_of_week === selectedDay),
    [masterTimetable, selectedDay],
  )

  if (loading && !data) {
    return (
      <div className="daily-att-page" style={{ padding: '60px 20px', textAlign: 'center' }}>
        <div className="admin-loading-card" style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
          <RefreshCw className="admin-spin" size={20} />
          <span>Loading dashboard...</span>
        </div>
      </div>
    )
  }

  return (
    <div className="daily-att-page">
      {/* Header matching User Side, Timesheet, and Daily Attendance */}
      <div className="daily-att-header">
        <div>
          <h1>Dashboard</h1>
          <div className="daily-att-breadcrumb">
            <span>AttendEase</span>
            <span>&rsaquo;</span>
            <strong>Dashboard</strong>
          </div>
        </div>

        <div className="daily-att-toolbar-right">
          <button
            type="button"
            className="button button-secondary button-sm"
            onClick={() => void loadDashboard()}
            disabled={refreshing}
          >
            <RefreshCw size={13} className={refreshing ? 'admin-spin' : ''} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="banner banner-error mb-4">
          <AlertCircle size={18} />
          <div>{error}</div>
        </div>
      )}

      {/* 4 Essential KPI Cards */}
      <section className="ts-kpi-grid" style={{ marginBottom: '16px' }}>
        <div className="ts-kpi-card" onClick={() => onNavigate('visiting_faculty')} style={{ cursor: 'pointer' }}>
          <div className="ts-kpi-left">
            <div className="ts-kpi-icon ts-kpi-icon-blue">
              <Users size={18} />
            </div>
            <div className="ts-kpi-copy">
              <div className="ts-kpi-label">Visiting Faculty</div>
              <div className="ts-kpi-sub">{s?.active_faculty ?? 0} active · {s?.inactive_faculty ?? 0} inactive</div>
            </div>
          </div>
          <div className="ts-kpi-val">{s?.total_visiting_faculty ?? 0}</div>
        </div>

        <div className="ts-kpi-card" onClick={() => onNavigate('attendance')} style={{ cursor: 'pointer' }}>
          <div className="ts-kpi-left">
            <div className="ts-kpi-icon" style={{ background: '#dcfce7', color: '#15803d' }}>
              <UserCheck size={18} />
            </div>
            <div className="ts-kpi-copy">
              <div className="ts-kpi-label">Present Today</div>
              <div className="ts-kpi-sub">
                {s?.faculty_currently_on_campus ?? 0} on campus · {s?.late_arrivals ?? 0} late
              </div>
            </div>
          </div>
          <div className="ts-kpi-val">{s?.present_today ?? 0}</div>
        </div>

        <div className="ts-kpi-card" onClick={() => onNavigate('timetable')} style={{ cursor: 'pointer' }}>
          <div className="ts-kpi-left">
            <div className="ts-kpi-icon ts-kpi-icon-amber">
              <BookOpen size={18} />
            </div>
            <div className="ts-kpi-copy">
              <div className="ts-kpi-label">Today&apos;s Lectures</div>
              <div className="ts-kpi-sub">{s?.completed_lectures ?? 0} completed</div>
            </div>
          </div>
          <div className="ts-kpi-val">{s?.today_scheduled_lectures ?? 0}</div>
        </div>

        <div className="ts-kpi-card" onClick={() => onNavigate('face_registration')} style={{ cursor: 'pointer' }}>
          <div className="ts-kpi-left">
            <div className="ts-kpi-icon ts-kpi-icon-pink">
              <Clock3 size={18} />
            </div>
            <div className="ts-kpi-copy">
              <div className="ts-kpi-label">Pending Approvals</div>
              <div className="ts-kpi-sub">Face, availability &amp; corrections</div>
            </div>
          </div>
          <div className="ts-kpi-val">{pendingTotal}</div>
        </div>
      </section>

      {/* Pending Action Chips */}
      <div className="admin-pending-strip" style={{ marginBottom: '16px' }}>
        <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#64748b', marginRight: '4px' }}>
          Pending Actions:
        </span>
        <button type="button" className="admin-pending-chip" onClick={() => onNavigate('face_registration')}>
          <Fingerprint size={14} />
          <span>Face Approvals</span>
          <strong>{s?.pending_biometric_enrollments ?? 0}</strong>
        </button>
        <button type="button" className="admin-pending-chip" onClick={() => onNavigate('availability')}>
          <UserCheck size={14} />
          <span>Availability</span>
          <strong>{s?.pending_availability_requests ?? 0}</strong>
        </button>
        <button type="button" className="admin-pending-chip" onClick={() => onNavigate('attendance_corrections')}>
          <FileEdit size={14} />
          <span>Corrections</span>
          <strong>{s?.pending_attendance_corrections ?? 0}</strong>
        </button>
        <button type="button" className="admin-pending-chip" onClick={() => onNavigate('additional_lectures')}>
          <Calendar size={14} />
          <span>Additional Lectures</span>
          <strong>{s?.pending_additional_lectures ?? 0}</strong>
        </button>
      </div>

      {/* Next Lecture Spotlight */}
      <section className="ts-employee-card" style={{ marginBottom: '16px' }}>
        <div className="ts-employee-left">
          <div className="ts-avatar" style={{ background: '#e0f2fe', color: '#0369a1' }}>
            <Clock3 size={20} />
          </div>
          <div>
            <div className="ts-meta-label" style={{ color: '#0284c7' }}>
              {nextLecture?.is_today ? 'NEXT LECTURE TODAY' : 'NEXT SCHEDULED LECTURE'}
            </div>
            <div className="ts-employee-name">
              {nextLecture ? nextLecture.subject : 'No upcoming lectures scheduled'}
            </div>
            <div className="daily-att-sub">
              {nextLecture
                ? `Faculty: ${nextLecture.faculty_name}`
                : 'Add entries in Lecture & Timetable Management to view upcoming sessions.'}
            </div>
          </div>
        </div>

        {nextLecture && (
          <div className="ts-employee-meta">
            <div className="ts-meta-col">
              <span className="ts-meta-label">FACULTY</span>
              <strong className="ts-meta-value">{nextLecture.faculty_name}</strong>
            </div>
            <div className="ts-meta-col">
              <span className="ts-meta-label">DAY &amp; TIME</span>
              <strong className="ts-meta-value">
                {nextLecture.day_name}, {nextLecture.start_time} – {nextLecture.end_time}
              </strong>
            </div>
            <div className="ts-meta-col">
              <span className="ts-meta-label">CLASSROOM</span>
              <strong className="ts-meta-value">Room {nextLecture.room}</strong>
            </div>
          </div>
        )}
      </section>

      {/* Master Timetable (Day-Wise) */}
      <div className="daily-att-card" style={{ marginBottom: '16px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            padding: '16px 18px',
            borderBottom: '1px solid #e2e8f0',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700, color: '#0f172a' }}>
              Master Timetable (Day-Wise)
            </h3>
            <div className="daily-att-sub">
              Who is scheduled next across each day of the week
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div className="daily-att-pill-tabs">
              {WEEKDAYS.map((d) => {
                const count = masterTimetable.filter((m) => m.day_of_week === d.idx).length
                const isSelected = selectedDay === d.idx
                return (
                  <button
                    key={d.idx}
                    type="button"
                    className={`daily-att-pill-tab ${isSelected ? 'active' : ''}`}
                    onClick={() => setSelectedDay(d.idx)}
                  >
                    <span>{d.short}</span>
                    <span
                      style={{
                        fontSize: '10.5px',
                        fontWeight: 700,
                        padding: '1px 6px',
                        borderRadius: '8px',
                        background: isSelected ? '#e0f2fe' : '#e2e8f0',
                        color: isSelected ? '#0369a1' : '#475569',
                      }}
                    >
                      {count}
                    </span>
                  </button>
                )
              })}
            </div>

            <button
              type="button"
              className="button button-secondary button-sm"
              onClick={() => onNavigate('timetable')}
            >
              Manage Timetable <ChevronRight size={14} />
            </button>
          </div>
        </div>

        <div className="table-scroll">
          <table className="daily-att-table">
            <thead>
              <tr>
                <th>TIME SLOT</th>
                <th>SUBJECT</th>
                <th>FACULTY</th>
                <th>CLASSROOM</th>
                <th>STATUS</th>
              </tr>
            </thead>
            <tbody>
              {selectedDayLectures.length === 0 ? (
                <tr>
                  <td colSpan={5} className="daily-att-empty">
                    No lectures scheduled on {WEEKDAYS.find((d) => d.idx === selectedDay)?.label}.
                  </td>
                </tr>
              ) : (
                selectedDayLectures.map((lec) => (
                  <tr key={`${lec.day_of_week}-${lec.id}`} className="daily-att-row" style={{ cursor: 'default' }}>
                    <td>
                      <div className="daily-att-punch-range">
                        {lec.start_time} – {lec.end_time}
                      </div>
                    </td>
                    <td>
                      <div className="daily-att-emp-name" style={{ textTransform: 'none', fontSize: '13.5px' }}>
                        {lec.subject}
                      </div>
                      {lec.course_name && <div className="daily-att-sub">{lec.course_name}</div>}
                    </td>
                    <td>
                      <div className="daily-att-metric" style={{ fontSize: '13px' }}>
                        {lec.faculty_name}
                      </div>
                      {lec.employee_id && <div className="daily-att-sub">{lec.employee_id}</div>}
                    </td>
                    <td>
                      <span className="daily-att-sub" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#334155', fontWeight: 600 }}>
                        <MapPin size={13} className="th-icon-blue" /> {lec.room}
                      </span>
                    </td>
                    <td>{renderSlotBadge(lec.status)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Today's Attendance Activity */}
      <div className="daily-att-card">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            padding: '16px 18px',
            borderBottom: '1px solid #e2e8f0',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700, color: '#0f172a' }}>
              Recent Attendance Activity
            </h3>
            <div className="daily-att-sub">Latest faculty punch-in and punch-out records</div>
          </div>
          <button
            type="button"
            className="button button-secondary button-sm"
            onClick={() => onNavigate('attendance')}
          >
            View All <ChevronRight size={14} />
          </button>
        </div>

        <div className="table-scroll">
          <table className="daily-att-table">
            <thead>
              <tr>
                <th>FACULTY</th>
                <th>DATE</th>
                <th>PUNCH IN</th>
                <th>PUNCH OUT</th>
                <th>STATUS</th>
              </tr>
            </thead>
            <tbody>
              {f?.recent_activity && f.recent_activity.length > 0 ? (
                f.recent_activity.map((item) => (
                  <tr key={item.id} className="daily-att-row" style={{ cursor: 'default' }}>
                    <td>
                      <div className="daily-att-emp-name" style={{ textTransform: 'none', fontSize: '13px' }}>
                        {item.faculty_name}
                      </div>
                      <div className="daily-att-sub">{item.employee_id}</div>
                    </td>
                    <td>
                      <div className="daily-att-sub" style={{ color: '#334155', fontWeight: 600 }}>
                        {item.date}
                      </div>
                    </td>
                    <td>
                      <div className="daily-att-metric" style={{ fontSize: '13px' }}>{item.punch_in}</div>
                    </td>
                    <td>
                      <div className="daily-att-metric" style={{ fontSize: '13px' }}>{item.punch_out}</div>
                    </td>
                    <td>
                      <span className={`badge badge-${item.status}`}>{item.status}</span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="daily-att-empty">
                    No attendance activity recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
