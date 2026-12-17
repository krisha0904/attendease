import React, { useEffect, useState } from 'react'
import {
  AlertCircle, AlertTriangle, CalendarCheck, CheckCircle2,
  ChevronDown, ChevronRight, Clock, Clock3, Copy, DoorOpen, Download, Edit3, FileSpreadsheet,
  LayoutGrid, List, Plus, Power, RefreshCw, Search, ShieldAlert,
  Trash2, UploadCloud, UserCheck, UserPlus, Users, X
} from 'lucide-react'
import { api, errorMessage, fetchJson } from './api'
import { FilterPopover } from './FilterPopover'

type ScheduleGridRow = {
  id: string
  date: string
  userId?: number | ''
  employeeId?: string
  subject: string
  course: string
  startTime: string
  endTime: string
  room: string
}

interface LectureItem {
  id: number
  user_id: number
  faculty_name: string
  employee_id: string
  faculty_email: string
  department_id: number | null
  department_name: string | null
  subject_id: number | null
  subject: string
  subject_code: string | null
  course_id: number | null
  course_name: string | null
  course_code: string | null
  academic_year_id: number | null
  academic_year_name: string | null
  classroom_id: number | null
  room: string | null
  room_number: string
  building: string | null
  floor: string | null
  semester: number | null
  lecture_type: string
  lecture_date?: string | null
  day_of_week: number
  day_name: string
  start_time: string
  end_time: string
  status: string
  cancellation_reason: string | null
  substitute_faculty_id: number | null
  substitute_faculty_name: string | null
  substitute_employee_id: string | null
  is_active: boolean
  created_at: string | null
}

interface SummaryKPIs {
  total_lectures: number
  today_lectures: number
  assigned_faculty_count: number
  classrooms_allocated: number
  substitute_count: number
  cancelled_count: number
}

interface LookupDepartment {
  id: number
  name: string
  code: string
}

interface LookupCourse {
  id: number
  name: string
  code: string
  department_id: number | null
}

interface LookupSubject {
  id: number
  name: string
  code: string
  department_id: number | null
  course_id: number | null
  semester: number
  subject_type: string
}

interface LookupClassroom {
  id: number
  room_number: string
  building: string
  floor: string
  capacity: number
  room_type: string
}

interface LookupFaculty {
  id: number
  full_name: string
  employee_id: string
  department: string | null
  department_id: number | null
}

interface LookupAcademicYear {
  id: number
  name: string
  is_current: boolean
}

const WEEKDAYS = [
  { index: 0, label: 'Monday' },
  { index: 1, label: 'Tuesday' },
  { index: 2, label: 'Wednesday' },
  { index: 3, label: 'Thursday' },
  { index: 4, label: 'Friday' },
  { index: 5, label: 'Saturday' },
  { index: 6, label: 'Sunday' },
]

export function LectureTimetablePage() {
  const [viewMode, setViewMode] = useState<'matrix' | 'table'>('table')
  const [loading, setLoading] = useState(true)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  // Data
  const [lectures, setLectures] = useState<LectureItem[]>([])
  const [summary, setSummary] = useState<SummaryKPIs>({
    total_lectures: 0,
    today_lectures: 0,
    assigned_faculty_count: 0,
    classrooms_allocated: 0,
    substitute_count: 0,
    cancelled_count: 0,
  })

  // Lookups
  const [departments, setDepartments] = useState<LookupDepartment[]>([])
  const [courses, setCourses] = useState<LookupCourse[]>([])
  const [subjects, setSubjects] = useState<LookupSubject[]>([])
  const [classrooms, setClassrooms] = useState<LookupClassroom[]>([])
  const [facultyMembers, setFacultyMembers] = useState<LookupFaculty[]>([])
  const [academicYears, setAcademicYears] = useState<LookupAcademicYear[]>([])

  // Filters
  const [search, setSearch] = useState('')
  const [deptFilter, setDeptFilter] = useState('all')
  const [courseFilter, setCourseFilter] = useState('all')
  const [dayFilter, setDayFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [expandedFacultyId, setExpandedFacultyId] = useState<number | null>(null)

  // Modals
  const [showAddEditModal, setShowAddEditModal] = useState(false)
  const [editingLecture, setEditingLecture] = useState<LectureItem | null>(null)
  const [formUserId, setFormUserId] = useState<number | ''>('')
  const [formDeptId, setFormDeptId] = useState<number | ''>('')
  const [formCourseId, setFormCourseId] = useState<number | ''>('')
  const [formSubjectId, setFormSubjectId] = useState<number | ''>('')
  const [formCustomSubject, setFormCustomSubject] = useState('')
  const [formClassroomId, setFormClassroomId] = useState<number | ''>('')
  const [formRoomStr, setFormRoomStr] = useState('')
  const [formAYId, setFormAYId] = useState<number | ''>('')
  const [formSemester, setFormSemester] = useState<number>(1)
  const [formType, setFormType] = useState('Theory')
  const [formLectureDate, setFormLectureDate] = useState<string>('')
  const [formDay, setFormDay] = useState<number>(0)
  const [formStartTime, setFormStartTime] = useState('09:00')
  const [formEndTime, setFormEndTime] = useState('10:30')
  const [formBusy, setFormBusy] = useState(false)

  // Real-time conflict feedback inside modal
  const [conflictWarning, setConflictWarning] = useState<string | null>(null)
  const [checkingConflict, setCheckingConflict] = useState(false)

  // Substitute Modal
  const [subModalLecture, setSubModalLecture] = useState<LectureItem | null>(null)
  const [selectedSubFacultyId, setSelectedSubFacultyId] = useState<number | ''>('')
  const [subModalBusy, setSubModalBusy] = useState(false)

  // Status Lifecycle Modal
  const [statusModalLecture, setStatusModalLecture] = useState<LectureItem | null>(null)
  const [targetStatus, setTargetStatus] = useState<string>('scheduled')
  const [cancelReason, setCancelReason] = useState<string>('')
  const [statusModalBusy, setStatusModalBusy] = useState(false)

  // Semester Schedule Planner Modal State (Admin)
  const [showBulkModal, setShowBulkModal] = useState(false)
  const [bulkMode, setBulkMode] = useState<'excel' | 'grid'>('excel')
  const [excelFile, setExcelFile] = useState<File | null>(null)
  const [excelParsedRows, setExcelParsedRows] = useState<ScheduleGridRow[]>([])
  const [excelErrors, setExcelErrors] = useState<string[]>([])
  const [bulkDefaultFacultyId, setBulkDefaultFacultyId] = useState<number | ''>('')
  const [gridRows, setGridRows] = useState<ScheduleGridRow[]>([])
  const [bulkBusy, setBulkBusy] = useState(false)

  // Load Main Timetable Data
  const loadTimetable = async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (deptFilter !== 'all') params.append('department_id', deptFilter)
      if (courseFilter !== 'all') params.append('course_id', courseFilter)
      if (dayFilter !== 'all') params.append('day_of_week', dayFilter)
      if (statusFilter !== 'all') params.append('status_filter', statusFilter)
      if (search.trim()) params.append('search', search.trim())

      const res = await fetchJson<{ items: LectureItem[]; summary: SummaryKPIs }>(
        `/admin/timetable?${params.toString()}`
      )
      const nextLectures = res.items || []
      setLectures(nextLectures)
      setSummary(res.summary || {
        total_lectures: 0,
        today_lectures: 0,
        assigned_faculty_count: 0,
        classrooms_allocated: 0,
        substitute_count: 0,
        cancelled_count: 0,
      })
    } catch (err) {
      setFeedback({ type: 'error', message: errorMessage(err) })
    } finally {
      setLoading(false)
    }
  }

  // Load auxiliary lookup catalogs once
  useEffect(() => {
    const loadLookups = async () => {
      try {
        const [deptsRes, coursesRes, subsRes, roomsRes, facRes, aysRes] = await Promise.all([
          fetchJson<{ items: LookupDepartment[] }>('/admin/academic/departments').catch(() => ({ items: [] })),
          fetchJson<{ items: LookupCourse[] }>('/admin/academic/courses').catch(() => ({ items: [] })),
          fetchJson<{ items: LookupSubject[] }>('/admin/academic/subjects').catch(() => ({ items: [] })),
          fetchJson<{ items: LookupClassroom[] }>('/admin/academic/classrooms').catch(() => ({ items: [] })),
          fetchJson<LookupFaculty[]>('/directory').catch(() => []),
          fetchJson<LookupAcademicYear[]>('/admin/academic/academic-years').catch(() => []),
        ])

        setDepartments(deptsRes.items || [])
        setCourses(coursesRes.items || [])
        setSubjects(subsRes.items || [])
        setClassrooms(roomsRes.items || [])
        setFacultyMembers((facRes || []).filter((f: any) => f.role === 'faculty' || f.designation?.includes('Faculty') || f.designation?.includes('Professor')))
        setAcademicYears(aysRes || [])
      } catch (err) {
        console.error('Lookup load error', err)
      }
    }
    void loadLookups()
  }, [])

  useEffect(() => {
    void loadTimetable()
  }, [deptFilter, courseFilter, dayFilter, statusFilter, search])

  // Real-time pre-flight conflict check in Add/Edit modal
  useEffect(() => {
    if (!showAddEditModal || !formUserId || !formStartTime || !formEndTime) {
      setConflictWarning(null)
      return
    }

    const timer = setTimeout(async () => {
      setCheckingConflict(true)
      try {
        const checkRes = await api.post<{
          has_conflict: boolean
          conflict_type: string | null
          conflict_message: string | null
        }>('/admin/timetable/check-conflict', {
          user_id: Number(formUserId),
          classroom_id: formClassroomId ? Number(formClassroomId) : null,
          room: formRoomStr.trim() || null,
          day_of_week: Number(formDay),
          start_time: formStartTime,
          end_time: formEndTime,
          exclude_id: editingLecture ? editingLecture.id : null,
        })

        if (checkRes.data && checkRes.data.has_conflict) {
          setConflictWarning(checkRes.data.conflict_message)
        } else {
          setConflictWarning(null)
        }
      } catch {
        // silent fail on preflight
      } finally {
        setCheckingConflict(false)
      }
    }, 350)

    return () => clearTimeout(timer)
  }, [showAddEditModal, formUserId, formClassroomId, formRoomStr, formDay, formStartTime, formEndTime, editingLecture])

  // Open Add Modal
  const openAddModal = () => {
    setEditingLecture(null)
    setFormUserId(facultyMembers[0]?.id || '')
    setFormDeptId(departments[0]?.id || '')
    setFormCourseId(courses[0]?.id || '')
    setFormSubjectId(subjects[0]?.id || '')
    setFormCustomSubject('')
    setFormClassroomId(classrooms[0]?.id || '')
    setFormRoomStr('')
    const activeAY = academicYears.find(y => y.is_current)
    setFormAYId(activeAY ? activeAY.id : (academicYears[0]?.id || ''))
    setFormSemester(1)
    setFormType('Theory')
    setFormLectureDate('')
    setFormDay(0)
    setFormStartTime('09:00')
    setFormEndTime('10:30')
    setConflictWarning(null)
    setShowAddEditModal(true)
  }

  // Open Edit Modal
  const openEditModal = (lec: LectureItem) => {
    setEditingLecture(lec)
    setFormUserId(lec.user_id)
    setFormDeptId(lec.department_id || '')
    setFormCourseId(lec.course_id || '')
    setFormSubjectId(lec.subject_id || '')
    setFormCustomSubject(lec.subject)
    setFormClassroomId(lec.classroom_id || '')
    setFormRoomStr(lec.room || '')
    setFormAYId(lec.academic_year_id || '')
    setFormSemester(lec.semester || 1)
    setFormType(lec.lecture_type || 'Theory')
    setFormLectureDate(lec.lecture_date || '')
    setFormDay(lec.day_of_week)
    setFormStartTime(lec.start_time)
    setFormEndTime(lec.end_time)
    setConflictWarning(null)
    setShowAddEditModal(true)
  }

  // Handle Form Subject Select
  const handleSubjectChange = (subIdStr: string) => {
    const id = Number(subIdStr)
    setFormSubjectId(id)
    const subObj = subjects.find(s => s.id === id)
    if (subObj) {
      if (subObj.department_id) setFormDeptId(subObj.department_id)
      if (subObj.course_id) setFormCourseId(subObj.course_id)
      if (subObj.semester) setFormSemester(subObj.semester)
      if (subObj.subject_type) setFormType(subObj.subject_type)
    }
  }

  // Submit Add or Edit
  const handleSubmitAddEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!formUserId) {
      alert('Please select a faculty member.')
      return
    }
    if (formEndTime <= formStartTime) {
      alert('Lecture end time must be after the start time.')
      return
    }

    setFormBusy(true)
    try {
      const payload: any = {
        user_id: Number(formUserId),
        department_id: formDeptId ? Number(formDeptId) : null,
        course_id: formCourseId ? Number(formCourseId) : null,
        subject_id: formSubjectId ? Number(formSubjectId) : null,
        subject: formCustomSubject.trim() || undefined,
        classroom_id: formClassroomId ? Number(formClassroomId) : null,
        room: formRoomStr.trim() || undefined,
        academic_year_id: formAYId ? Number(formAYId) : null,
        semester: Number(formSemester),
        lecture_type: formType,
        lecture_date: formLectureDate || null,
        day_of_week: Number(formDay),
        start_time: formStartTime,
        end_time: formEndTime,
      }

      if (editingLecture) {
        await api.put(`/admin/timetable/${editingLecture.id}`, payload)
        setFeedback({ type: 'success', message: 'Lecture session updated successfully.' })
      } else {
        await api.post('/admin/timetable', payload)
        setFeedback({ type: 'success', message: 'New lecture timetable session created successfully.' })
      }
      setShowAddEditModal(false)
      loadTimetable()
    } catch (err) {
      setFeedback({ type: 'error', message: errorMessage(err) })
    } finally {
      setFormBusy(false)
    }
  }

  // Open Substitute Modal
  const openSubstituteModal = (lec: LectureItem) => {
    setSubModalLecture(lec)
    setSelectedSubFacultyId(lec.substitute_faculty_id || '')
  }

  // Submit Substitute Assignment
  const handleSaveSubstitute = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!subModalLecture) return
    setSubModalBusy(true)
    try {
      await api.post(`/admin/timetable/${subModalLecture.id}/assign-substitute`, {
        substitute_faculty_id: selectedSubFacultyId ? Number(selectedSubFacultyId) : null,
      })
      setFeedback({
        type: 'success',
        message: selectedSubFacultyId
          ? 'Substitute faculty assigned successfully.'
          : 'Substitute faculty removed; primary faculty restored.',
      })
      setSubModalLecture(null)
      loadTimetable()
    } catch (err) {
      setFeedback({ type: 'error', message: errorMessage(err) })
    } finally {
      setSubModalBusy(false)
    }
  }

  // Open Status Lifecycle Modal
  const openStatusModal = (lec: LectureItem) => {
    setStatusModalLecture(lec)
    setTargetStatus(lec.status || 'scheduled')
    setCancelReason(lec.cancellation_reason || '')
  }

  // Submit Status Change
  const handleSaveStatus = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!statusModalLecture) return
    setStatusModalBusy(true)
    try {
      await api.patch(`/admin/timetable/${statusModalLecture.id}/status`, {
        status: targetStatus,
        cancellation_reason: targetStatus === 'cancelled' ? cancelReason.trim() || 'Cancelled by admin' : null,
      })
      setFeedback({ type: 'success', message: `Lecture status changed to ${targetStatus}.` })
      setStatusModalLecture(null)
      loadTimetable()
    } catch (err) {
      setFeedback({ type: 'error', message: errorMessage(err) })
    } finally {
      setStatusModalBusy(false)
    }
  }

  // Delete Lecture
  const handleDeleteLecture = async (lec: LectureItem) => {
    if (!confirm(`Are you sure you want to deactivate and remove lecture session "${lec.subject}" (${lec.day_name} ${lec.start_time}-${lec.end_time})?`)) return
    try {
      await api.delete(`/admin/timetable/${lec.id}`)
      setFeedback({ type: 'success', message: `Lecture session removed.` })
      loadTimetable()
    } catch (err) {
      setFeedback({ type: 'error', message: errorMessage(err) })
    }
  }

  // --- Semester Schedule Planner (Bulk Import) Handlers ---
  async function handleExcelFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setExcelFile(file)
    setExcelErrors([])
    setExcelParsedRows([])
    try {
      const response = await api.post<{
        rows: Omit<ScheduleGridRow, 'userId'>[]
        errors: string[]
      }>('/timetable/bulk-import/preview', file, {
        headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
      })
      setExcelParsedRows(response.data.rows.map((row) => ({ ...row, userId: '' })))
      setExcelErrors(response.data.errors)
      if (!response.data.rows.length && !response.data.errors.length) {
        setExcelErrors(['The Excel workbook contains no schedule records.'])
      }
    } catch (err) {
      setExcelFile(null)
      setExcelErrors([errorMessage(err)])
    }
    e.target.value = ''
  }

  async function downloadScheduleExcelTemplate() {
    try {
      const response = await api.get('/timetable/bulk-import/template.xlsx', { responseType: 'blob' })
      const url = window.URL.createObjectURL(response.data)
      const link = document.createElement('a')
      link.href = url
      link.download = 'attendease_schedule_template.xlsx'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
    } catch (err) {
      setFeedback({ type: 'error', message: errorMessage(err) })
    }
  }

  function handleAddGridRow() {
    const lastRow = gridRows[gridRows.length - 1]
    const todayStr = new Date().toISOString().split('T')[0]
    setGridRows((prev) => [
      ...prev,
      {
        id: `grid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        date: lastRow ? lastRow.date : todayStr,
        userId: lastRow?.userId || bulkDefaultFacultyId || (facultyMembers[0]?.id || ''),
        subject: '',
        course: lastRow ? lastRow.course : '',
        startTime: lastRow ? lastRow.startTime : '09:00',
        endTime: lastRow ? lastRow.endTime : '10:00',
        room: lastRow ? lastRow.room : '',
      },
    ])
  }

  function handleDuplicateRow(row: ScheduleGridRow) {
    const d = new Date(row.date)
    d.setDate(d.getDate() + 7)
    const nextDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    setGridRows((prev) => [
      ...prev,
      {
        ...row,
        id: `grid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        date: nextDate,
      },
    ])
  }

  function handleDuplicateAllNextWeek() {
    if (gridRows.length === 0) return
    setGridRows((prev) => [
      ...prev,
      ...prev.map((row) => {
        const d = new Date(row.date)
        d.setDate(d.getDate() + 7)
        const nextDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
        return {
          ...row,
          id: `grid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          date: nextDate,
        }
      }),
    ])
  }

  function handleRemoveGridRow(id: string) {
    setGridRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== id) : prev))
  }

  function handleUpdateGridRow(id: string, field: keyof ScheduleGridRow, value: any) {
    setGridRows((prev) =>
      prev.map((r) => (r.id === id ? { ...r, [field]: value } : r))
    )
  }

  async function handleBulkSubmit(rowsToImport: ScheduleGridRow[]) {
    const validRows = rowsToImport.filter((r) => r.subject.trim() && r.date)
    if (validRows.length === 0) {
      setFeedback({ type: 'error', message: 'Please provide at least one valid lecture row with a Date and Subject.' })
      return
    }
    setBulkBusy(true)
    try {
      const items = validRows.map((r) => ({
        lecture_date: r.date,
        subject: r.subject.trim(),
        course_name: r.course?.trim() || null,
        start_time: r.startTime,
        end_time: r.endTime,
        room: r.room?.trim() || null,
        employee_id: r.employeeId?.trim() || undefined,
        user_id: r.userId ? Number(r.userId) : (bulkDefaultFacultyId ? Number(bulkDefaultFacultyId) : undefined),
      }))
      const res = await api.post<{ status: string; imported_count: number; message: string }>('/timetable/bulk-import', {
        target_user_id: bulkDefaultFacultyId ? Number(bulkDefaultFacultyId) : undefined,
        items,
      })
      setFeedback({
        type: 'success',
        message: res.data.message || `Successfully scheduled ${res.data.imported_count} lectures into the system!`,
      })
      setShowBulkModal(false)
      setExcelFile(null)
      setExcelParsedRows([])
      setExcelErrors([])
      loadTimetable()
    } catch (err) {
      setFeedback({ type: 'error', message: errorMessage(err) })
    } finally {
      setBulkBusy(false)
    }
  }

  // Render Status Badge
  const renderStatusBadge = (status: string) => {
    switch (status) {
      case 'in_progress':
        return (
          <span className="badge badge-approved" style={{ background: '#ecfdf5', color: '#047857' }}>
            <span className="live-dot" style={{ width: 6, height: 6 }} /> In Progress
          </span>
        )
      case 'completed':
        return (
          <span className="badge badge-approved">
            <CheckCircle2 size={11} /> Completed
          </span>
        )
      case 'cancelled':
        return (
          <span className="badge badge-rejected">
            <X size={11} /> Cancelled
          </span>
        )
      case 'rescheduled':
        return (
          <span className="badge badge-pending">
            <Clock size={11} /> Rescheduled
          </span>
        )
      default:
        return (
          <span className="badge badge-not_enrolled" style={{ background: '#f8fafc', color: '#334155' }}>
            <CalendarCheck size={11} /> Scheduled
          </span>
        )
    }
  }

  const searchTerm = search.trim().toLowerCase()
  const facultyScheduleRows = facultyMembers
    .filter((faculty) => deptFilter === 'all' || String(faculty.department_id) === deptFilter)
    .map((faculty) => ({
      faculty,
      lectures: lectures
        .filter((lecture) => lecture.user_id === faculty.id || lecture.substitute_faculty_id === faculty.id)
        .sort((first, second) =>
          first.day_of_week - second.day_of_week ||
          first.start_time.localeCompare(second.start_time),
        ),
    }))
    .filter(({ faculty, lectures: facultyLectures }) =>
      !searchTerm ||
      `${faculty.full_name} ${faculty.employee_id} ${faculty.department || ''}`.toLowerCase().includes(searchTerm) ||
      facultyLectures.length > 0,
    )
    .sort((first, second) => first.faculty.full_name.localeCompare(second.faculty.full_name))

  return (
    <div className="admin-page-container">
      {/* Page Header */}
      <div className="admin-page-header">
        <div className="admin-page-titles">
          <span className="admin-eyebrow">Academic Schedule & Timetable</span>
          <h1>Lecture & Timetable Management</h1>
          <p className="admin-page-desc">
            Configure weekly master schedules, prevent faculty & classroom collisions, manage room allocations, and handle substitute faculty.
          </p>
        </div>

        <div className="admin-header-actions">
          {/* View Mode Toggle */}
          <div className="timetable-view-toggle">
            <button
              type="button"
              className={`timetable-toggle-btn ${viewMode === 'matrix' ? 'toggle-active' : ''}`}
              onClick={() => setViewMode('matrix')}
              title="Interactive Weekly Matrix View"
            >
              <LayoutGrid size={14} /> Matrix View
            </button>
            <button
              type="button"
              className={`timetable-toggle-btn ${viewMode === 'table' ? 'toggle-active' : ''}`}
              onClick={() => setViewMode('table')}
              title="Schedule Table Directory View"
            >
              <List size={14} /> Schedule List
            </button>
          </div>

          <button
            type="button"
            className="button button-secondary"
            onClick={loadTimetable}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? 'admin-spin mr-1' : 'mr-1'} />
            Refresh
          </button>

          <button
            type="button"
            className="button button-secondary"
            onClick={() => {
              const todayStr = new Date().toISOString().split('T')[0]
              setBulkDefaultFacultyId(facultyMembers[0]?.id || '')
              setGridRows([
                {
                  id: `grid-${Date.now()}`,
                  date: todayStr,
                  userId: facultyMembers[0]?.id || '',
                  subject: '',
                  course: '',
                  startTime: '09:00',
                  endTime: '10:00',
                  room: '',
                },
              ])
              setShowBulkModal(true)
            }}
          >
            <FileSpreadsheet size={15} />
            <span>Bulk Import</span>
          </button>

          <button
            type="button"
            className="button button-primary"
            onClick={openAddModal}
          >
            <Plus size={15} /> Add Lecture
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div className={`notice notice-${feedback.type === 'success' ? 'success' : 'error'} mb-4`}>
          {feedback.type === 'success' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          <span>{feedback.message}</span>
          <button type="button" className="button-link ml-auto" onClick={() => setFeedback(null)}>
            <X size={14} />
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="admin-kpi-grid-6">
        <div className="admin-kpi-card">
          <div className="admin-kpi-icon-wrap">
            <Clock3 size={18} />
          </div>
          <div className="admin-kpi-content">
            <span className="admin-kpi-label">Weekly Lectures</span>
            <span className="admin-kpi-value">{summary.total_lectures}</span>
            <span className="admin-kpi-note">Active master sessions</span>
          </div>
        </div>

        <div className="admin-kpi-card">
          <div className="admin-kpi-icon-wrap">
            <CalendarCheck size={18} />
          </div>
          <div className="admin-kpi-content">
            <span className="admin-kpi-label">Today's Lectures</span>
            <span className="admin-kpi-value">{summary.today_lectures}</span>
            <span className="admin-kpi-note">Scheduled for today</span>
          </div>
        </div>

        <div className="admin-kpi-card">
          <div className="admin-kpi-icon-wrap">
            <Users size={18} />
          </div>
          <div className="admin-kpi-content">
            <span className="admin-kpi-label">Assigned Faculty</span>
            <span className="admin-kpi-value">{summary.assigned_faculty_count}</span>
            <span className="admin-kpi-note">Teaching this week</span>
          </div>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="panel mb-4">
        <div className="admin-filters-flex">
          <div className="admin-search-box">
            <Search size={15} />
            <input
              type="text"
              placeholder="Search faculty, subject, course, or room..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button type="button" className="search-clear-btn" onClick={() => setSearch('')}>
                <X size={13} />
              </button>
            )}
          </div>

          <div className="admin-filter-group">
            <FilterPopover
              categories={[
                {
                  key: 'department',
                  label: 'Department',
                  selected: deptFilter,
                  onChange: setDeptFilter,
                  options: departments.map((d) => ({ value: String(d.id), label: d.name, sublabel: d.code })),
                },
                {
                  key: 'course',
                  label: 'Course',
                  selected: courseFilter,
                  onChange: setCourseFilter,
                  options: courses.map((c) => ({ value: String(c.id), label: c.name, sublabel: c.code })),
                },
                {
                  key: 'day',
                  label: 'Day',
                  selected: dayFilter,
                  onChange: setDayFilter,
                  options: WEEKDAYS.map((w) => ({ value: String(w.index), label: w.label })),
                },
                {
                  key: 'status',
                  label: 'Status',
                  selected: statusFilter,
                  onChange: setStatusFilter,
                  options: [
                    { value: 'scheduled', label: 'Scheduled' },
                    { value: 'in_progress', label: 'In Progress' },
                    { value: 'completed', label: 'Completed' },
                    { value: 'cancelled', label: 'Cancelled' },
                  ],
                },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Main Content: MATRIX VIEW vs TABLE VIEW */}
      {loading ? (
        <div className="panel text-center p-6">
          <RefreshCw size={24} className="admin-spin mb-2" style={{ color: '#2563eb' }} />
          <p className="admin-page-desc">Loading lecture timetable & room allocations...</p>
        </div>
      ) : viewMode === 'matrix' ? (
        /* ================= MATRIX VIEW ================= */
        <div className="admin-timetable-matrix">
          {WEEKDAYS.slice(0, 6).map((day) => {
            const isToday = new Date().getDay() === (day.index === 6 ? 0 : day.index + 1)
            const daySessions = lectures.filter((l) => l.day_of_week === day.index)

            return (
              <div key={day.index} className={`timetable-day-col ${isToday ? 'col-today' : ''}`}>
                <div className="timetable-col-header">
                  <strong>{day.label}</strong>
                  <span className="timetable-col-badge">
                    {daySessions.length} {daySessions.length === 1 ? 'lecture' : 'lectures'}
                  </span>
                </div>

                <div className="timetable-col-body">
                  {daySessions.length === 0 ? (
                    <div className="empty-state" style={{ minHeight: 140, padding: 12 }}>
                      <Clock size={20} style={{ color: '#94a3b8' }} />
                      <span style={{ fontSize: 11, color: '#94a3b8' }}>No lectures scheduled</span>
                    </div>
                  ) : (
                    daySessions.map((lec) => (
                      <div
                        key={lec.id}
                        className={`timetable-session-card ${lec.status === 'cancelled' ? 'status-cancelled' : ''}`}
                      >
                        {/* Time & Duration */}
                        <div className="session-time-banner">
                          <span>
                            {lec.start_time} – {lec.end_time}
                          </span>
                          <span className="session-duration">{lec.lecture_type}</span>
                        </div>

                        {/* Subject & Code */}
                        <div className="session-title">
                          {lec.subject}
                          {lec.subject_code && (
                            <span style={{ fontSize: 10.5, color: '#64748b', marginLeft: 6, fontWeight: 500 }}>
                              ({lec.subject_code})
                            </span>
                          )}
                        </div>

                        {/* Course & Semester */}
                        <div className="session-meta-row">
                          <span style={{ fontSize: 10.5, color: '#475569' }}>
                            {lec.course_name ? lec.course_name : 'General'}
                            {lec.semester ? ` · Sem ${lec.semester}` : ''}
                          </span>
                        </div>

                        {/* Faculty Profile */}
                        <div className="session-teacher">
                          <div
                            className="faculty-avatar-circle"
                            style={{ width: 22, height: 22, fontSize: 9 }}
                          >
                            {lec.faculty_name.charAt(0)}
                          </div>
                          <span style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                            {lec.faculty_name}
                          </span>
                        </div>

                        {/* Substitute Faculty if assigned */}
                        {lec.substitute_faculty_name && (
                          <div className="session-substitute-pill">
                            <UserCheck size={11} />
                            <span>Sub: {lec.substitute_faculty_name}</span>
                          </div>
                        )}

                        {/* Room Allocation */}
                        <div className="session-room-pill">
                          <DoorOpen size={11} />
                          <span>{lec.room || 'TBA'}</span>
                        </div>

                        {/* Status badge */}
                        <div style={{ marginTop: 2 }}>{renderStatusBadge(lec.status)}</div>

                        {/* Actions */}
                        <div className="session-actions-bar">
                          <button
                            type="button"
                            className="button-link"
                            title="Assign Substitute Faculty"
                            onClick={() => openSubstituteModal(lec)}
                            style={{ fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 3 }}
                          >
                            <UserPlus size={12} /> Substitute
                          </button>
                          <button
                            type="button"
                            className="button-link"
                            title="Update Status / Cancel"
                            onClick={() => openStatusModal(lec)}
                            style={{ fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 3 }}
                          >
                            <Power size={12} /> Status
                          </button>
                          <button
                            type="button"
                            className="button-link"
                            title="Edit Lecture"
                            onClick={() => openEditModal(lec)}
                          >
                            <Edit3 size={12} />
                          </button>
                          <button
                            type="button"
                            className="button-link text-red"
                            title="Deactivate Lecture"
                            onClick={() => handleDeleteLecture(lec)}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        /* ================= FACULTY SCHEDULE DIRECTORY ================= */
        <div className="panel">
          <p className="muted" style={{ margin: '0 0 12px' }}>
            Select a faculty member or the arrow to view their lectures.
          </p>
          <div className="table-scroll">
            <table className="admin-data-table">
              <thead>
                <tr>
                  <th>Faculty Member</th>
                  <th>Department</th>
                  <th>Scheduled Lectures</th>
                  <th aria-label="Expand faculty schedule"></th>
                </tr>
              </thead>
              <tbody>
                {facultyScheduleRows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-center p-6 text-muted">
                      No faculty members match your search and department filters.
                    </td>
                  </tr>
                ) : (
                  facultyScheduleRows.map(({ faculty, lectures: facultyLectures }) => {
                    const isExpanded = expandedFacultyId === faculty.id
                    return (
                      <React.Fragment key={faculty.id}>
                        <tr style={{ background: isExpanded ? '#f8fafc' : undefined }}>
                          <td>
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              aria-controls={`faculty-schedule-${faculty.id}`}
                              onClick={() => setExpandedFacultyId(isExpanded ? null : faculty.id)}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 10,
                                width: '100%',
                                padding: 0,
                                border: 0,
                                background: 'transparent',
                                color: 'inherit',
                                textAlign: 'left',
                                cursor: 'pointer',
                              }}
                            >
                              <span className="faculty-avatar-circle" style={{ width: 30, height: 30, fontSize: 12 }}>
                                {faculty.full_name.charAt(0).toUpperCase()}
                              </span>
                              <span>
                                <strong style={{ display: 'block' }}>{faculty.full_name}</strong>
                                <span style={{ fontSize: 11, color: '#64748b' }}>{faculty.employee_id}</span>
                              </span>
                            </button>
                          </td>
                          <td>{faculty.department || 'General Dept'}</td>
                          <td>
                            <span className="dept-tag">
                              {facultyLectures.length} {facultyLectures.length === 1 ? 'lecture' : 'lectures'}
                            </span>
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <button
                              type="button"
                              className="button button-secondary button-compact"
                              aria-label={`${isExpanded ? 'Hide' : 'Show'} ${faculty.full_name}'s lectures`}
                              aria-expanded={isExpanded}
                              aria-controls={`faculty-schedule-${faculty.id}`}
                              onClick={() => setExpandedFacultyId(isExpanded ? null : faculty.id)}
                              title={isExpanded ? 'Hide lectures' : 'Show lectures'}
                            >
                              {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                            </button>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr id={`faculty-schedule-${faculty.id}`}>
                            <td colSpan={4} style={{ padding: 12, background: '#f8fafc' }}>
                              {facultyLectures.length === 0 ? (
                                <div className="text-center p-4 text-muted">
                                  No lectures match the selected filters for this faculty member.
                                </div>
                              ) : (
                                <div className="table-scroll" style={{ border: '1px solid #e2e8f0', borderRadius: 8 }}>
                                  <table className="admin-data-table" style={{ margin: 0 }}>
                                    <thead>
                                      <tr>
                                        <th>Day & Slot</th>
                                        <th>Subject & Course</th>
                                        <th>Room</th>
                                        <th>Status</th>
                                        <th style={{ textAlign: 'right' }}>Actions</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {facultyLectures.map((lecture) => (
                                        <tr key={lecture.id}>
                                          <td>
                                            <strong>{lecture.day_name}</strong>
                                            <div style={{ fontSize: 11, color: '#2563eb', fontWeight: 600 }}>
                                              {lecture.start_time} – {lecture.end_time}
                                            </div>
                                          </td>
                                          <td>
                                            <div style={{ fontWeight: 700, color: '#0f172a' }}>{lecture.subject}</div>
                                            <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 2 }}>
                                              <span className="dept-tag">{lecture.lecture_type}</span>
                                              <span style={{ fontSize: 11, color: '#64748b' }}>
                                                {lecture.course_name
                                                  ? `${lecture.course_name} (Sem ${lecture.semester || 1})`
                                                  : lecture.subject_code || 'Core Subject'}
                                              </span>
                                            </div>
                                            {lecture.substitute_faculty_id === faculty.id && (
                                              <div className="session-substitute-pill" style={{ marginTop: 4 }}>
                                                <UserCheck size={11} /> Substitute assignment
                                              </div>
                                            )}
                                            {lecture.substitute_faculty_name && lecture.substitute_faculty_id !== faculty.id && (
                                              <div className="session-substitute-pill" style={{ marginTop: 4 }}>
                                                <UserCheck size={11} /> Sub: {lecture.substitute_faculty_name}
                                              </div>
                                            )}
                                          </td>
                                          <td>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                              <DoorOpen size={13} style={{ color: '#64748b' }} />
                                              <strong>{lecture.room || 'TBA'}</strong>
                                            </div>
                                            {lecture.building && (
                                              <div style={{ fontSize: 10.5, color: '#64748b' }}>
                                                {lecture.building} {lecture.floor ? `· ${lecture.floor}` : ''}
                                              </div>
                                            )}
                                          </td>
                                          <td>
                                            {renderStatusBadge(lecture.status)}
                                            {lecture.cancellation_reason && (
                                              <div style={{ fontSize: 10, color: '#dc2626', marginTop: 2 }}>
                                                {lecture.cancellation_reason}
                                              </div>
                                            )}
                                          </td>
                                          <td style={{ textAlign: 'right' }}>
                                            <div className="admin-inline-actions" style={{ justifyContent: 'flex-end' }}>
                                              <button
                                                type="button"
                                                className="button button-secondary button-compact"
                                                onClick={() => openSubstituteModal(lecture)}
                                                title="Assign Substitute Faculty"
                                              >
                                                <UserPlus size={12} />
                                              </button>
                                              <button
                                                type="button"
                                                className="button button-secondary button-compact"
                                                onClick={() => openStatusModal(lecture)}
                                                title="Status Lifecycle"
                                              >
                                                <Power size={12} />
                                              </button>
                                              <button
                                                type="button"
                                                className="button button-secondary button-compact"
                                                onClick={() => openEditModal(lecture)}
                                                title="Edit Lecture"
                                              >
                                                <Edit3 size={12} />
                                              </button>
                                              <button
                                                type="button"
                                                className="button button-danger button-compact"
                                                onClick={() => handleDeleteLecture(lecture)}
                                                title="Deactivate Lecture"
                                              >
                                                <Trash2 size={12} />
                                              </button>
                                            </div>
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}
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
        </div>
      )}

      {/* ================= MODAL: ADD / EDIT LECTURE ================= */}
      {showAddEditModal && (
        <div className="admin-modal-backdrop">
          <div className="admin-modal" style={{ width: 'min(760px, 100%)' }}>
            <div className="admin-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Clock3 size={19} style={{ color: '#2563eb' }} />
                <h3>{editingLecture ? 'Edit Lecture Session' : 'Schedule New Weekly Lecture'}</h3>
              </div>
              <button
                type="button"
                className="button-link"
                onClick={() => setShowAddEditModal(false)}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmitAddEdit}>
              <div className="admin-modal-body">
                {feedback?.type === 'error' && (
                  <div className="conflict-warning-box" style={{ marginBottom: 12 }}>
                    <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2, color: '#dc2626' }} />
                    <span style={{ color: '#991b1b', fontSize: 12.5 }}>{feedback.message}</span>
                  </div>
                )}
                {/* Conflict warning banner */}
                {conflictWarning && (
                  <div className="conflict-warning-box">
                    <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 2, color: '#dc2626' }} />
                    <div>
                      <strong style={{ color: '#dc2626' }}>Schedule Collision Detected:</strong>
                      <p style={{ margin: '4px 0 0', color: '#991b1b' }}>{conflictWarning}</p>
                    </div>
                  </div>
                )}

                <div className="profile-grid">
                  {/* Faculty Member */}
                  <div className="admin-form-group">
                    <label className="admin-form-label">
                      Visiting Faculty Member <span className="text-red">*</span>
                    </label>
                    <select
                      className="admin-select"
                      value={formUserId}
                      onChange={(e) => setFormUserId(Number(e.target.value))}
                      required
                    >
                      <option value="" disabled>
                        Select Faculty Member
                      </option>
                      {facultyMembers.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.full_name} ({f.employee_id}) · {f.department || 'All Depts'}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Department */}
                  <div className="admin-form-group">
                    <label className="admin-form-label">Academic Department</label>
                    <select
                      className="admin-select"
                      value={formDeptId}
                      onChange={(e) => setFormDeptId(e.target.value ? Number(e.target.value) : '')}
                    >
                      <option value="">General / None</option>
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.code})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Subject Catalog Mapping */}
                  <div className="admin-form-group">
                    <label className="admin-form-label">
                      Curriculum Subject <span className="text-red">*</span>
                    </label>
                    <select
                      className="admin-select"
                      value={formSubjectId}
                      onChange={(e) => handleSubjectChange(e.target.value)}
                    >
                      <option value="">Select from Course Subjects</option>
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.code}) · Sem {s.semester} [{s.subject_type}]
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Custom Subject Name (if not in catalog) */}
                  <div className="admin-form-group">
                    <label className="admin-form-label">Or Custom Subject Title</label>
                    <input
                      type="text"
                      className="admin-input"
                      placeholder="e.g. Guest Seminar on Cyber Security"
                      value={formCustomSubject}
                      onChange={(e) => setFormCustomSubject(e.target.value)}
                    />
                  </div>

                  {/* Course / Degree */}
                  <div className="admin-form-group">
                    <label className="admin-form-label">Course / Degree Program</label>
                    <select
                      className="admin-select"
                      value={formCourseId}
                      onChange={(e) => setFormCourseId(e.target.value ? Number(e.target.value) : '')}
                    >
                      <option value="">Select Course</option>
                      {courses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Semester */}
                  <div className="admin-form-group">
                    <label className="admin-form-label">Semester</label>
                    <select
                      className="admin-select"
                      value={formSemester}
                      onChange={(e) => setFormSemester(Number(e.target.value))}
                    >
                      {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((s) => (
                        <option key={s} value={s}>
                          Semester {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Classroom Allocation */}
                  <div className="admin-form-group">
                    <label className="admin-form-label">Campus Classroom</label>
                    <select
                      className="admin-select"
                      value={formClassroomId}
                      onChange={(e) => {
                        const cid = e.target.value ? Number(e.target.value) : ''
                        setFormClassroomId(cid)
                        const cObj = cid ? classrooms.find(r => r.id === cid) : undefined
                        if (cObj) setFormRoomStr(cObj.room_number)
                      }}
                    >
                      <option value="">Select Campus Classroom</option>
                      {classrooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.building} - {r.room_number} (Cap: {r.capacity}, {r.room_type})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Custom Room if outside catalog */}
                  <div className="admin-form-group">
                    <label className="admin-form-label">Or Room Label</label>
                    <input
                      type="text"
                      className="admin-input"
                      placeholder="e.g. Auditorium Hall B"
                      value={formRoomStr}
                      onChange={(e) => setFormRoomStr(e.target.value)}
                    />
                  </div>

                  {/* Academic Year */}
                  <div className="admin-form-group">
                    <label className="admin-form-label">Academic Year</label>
                    <select
                      className="admin-select"
                      value={formAYId}
                      onChange={(e) => setFormAYId(e.target.value ? Number(e.target.value) : '')}
                    >
                      {academicYears.map((ay) => (
                        <option key={ay.id} value={ay.id}>
                          {ay.name} {ay.is_current ? '(Current Active)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Lecture Type */}
                  <div className="admin-form-group">
                    <label className="admin-form-label">Lecture Session Type</label>
                    <select
                      className="admin-select"
                      value={formType}
                      onChange={(e) => setFormType(e.target.value)}
                    >
                      <option value="Theory">Theory Lecture</option>
                      <option value="Lab">Laboratory / Practical</option>
                      <option value="Tutorial">Tutorial / Discussion</option>
                      <option value="Seminar">Seminar / Workshop</option>
                    </select>
                  </div>

                  {/* Specific Calendar Date (Approach 2) */}
                  <div className="admin-form-group">
                    <label className="admin-form-label">Specific Calendar Date (Optional)</label>
                    <input
                      type="date"
                      className="admin-input"
                      value={formLectureDate}
                      onChange={(e) => {
                        const val = e.target.value
                        setFormLectureDate(val)
                        if (val) {
                          const dt = new Date(val)
                          const dayIdx = dt.getDay() === 0 ? 6 : dt.getDay() - 1
                          setFormDay(dayIdx)
                        }
                      }}
                    />
                    <span style={{ fontSize: '11px', color: '#64748b', marginTop: 2 }}>
                      {formLectureDate ? `Session scheduled for ${formLectureDate} only` : 'Leave blank for weekly repeating'}
                    </span>
                  </div>

                  {/* Day of the week */}
                  <div className="admin-form-group">
                    <label className="admin-form-label">Day of Week</label>
                    <select
                      className="admin-select"
                      value={formDay}
                      onChange={(e) => setFormDay(Number(e.target.value))}
                    >
                      {WEEKDAYS.map((w) => (
                        <option key={w.index} value={w.index}>
                          {w.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Time slots */}
                  <div className="admin-form-group">
                    <label className="admin-form-label">Timing Slot (Start & End)</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="time"
                        className="admin-input"
                        value={formStartTime}
                        onChange={(e) => setFormStartTime(e.target.value)}
                        required
                      />
                      <span>to</span>
                      <input
                        type="time"
                        className="admin-input"
                        value={formEndTime}
                        onChange={(e) => setFormEndTime(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="admin-modal-footer">
                {checkingConflict && (
                  <span style={{ fontSize: 11, color: '#64748b', marginRight: 'auto' }}>
                    <RefreshCw size={11} className="admin-spin" style={{ display: 'inline', marginRight: 4 }} />
                    Checking for faculty & room clashes...
                  </span>
                )}
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setShowAddEditModal(false)}
                  disabled={formBusy}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="button button-primary"
                  disabled={formBusy || !!conflictWarning}
                >
                  {formBusy ? 'Saving...' : editingLecture ? 'Update Lecture' : 'Save Timetable Slot'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: ASSIGN SUBSTITUTE FACULTY ================= */}
      {subModalLecture && (
        <div className="admin-modal-backdrop">
          <div className="admin-modal" style={{ width: 'min(540px, 100%)' }}>
            <div className="admin-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <UserCheck size={19} style={{ color: '#9333ea' }} />
                <h3>Assign Substitute Faculty</h3>
              </div>
              <button
                type="button"
                className="button-link"
                onClick={() => setSubModalLecture(null)}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveSubstitute}>
              <div className="admin-modal-body">
                <div className="biometric-overview-box mb-4" style={{ background: '#faf5ff', borderColor: '#e9d5ff' }}>
                  <strong style={{ display: 'block', fontSize: 13, color: '#581c87' }}>
                    {subModalLecture.subject}
                  </strong>
                  <div style={{ fontSize: 11.5, color: '#6b21a8', marginTop: 4 }}>
                    {subModalLecture.day_name} {subModalLecture.start_time} - {subModalLecture.end_time} · Room: {subModalLecture.room || 'TBA'}
                  </div>
                  <div style={{ fontSize: 11, color: '#7e22ce', marginTop: 2 }}>
                    Primary Assigned: <strong>{subModalLecture.faculty_name}</strong>
                  </div>
                </div>

                <div className="admin-form-group">
                  <label className="admin-form-label">Select Substitute Faculty Member</label>
                  <select
                    className="admin-select"
                    value={selectedSubFacultyId}
                    onChange={(e) => setSelectedSubFacultyId(e.target.value ? Number(e.target.value) : '')}
                  >
                    <option value="">-- No Substitute (Restore Primary Faculty) --</option>
                    {facultyMembers
                      .filter((f) => f.id !== subModalLecture.user_id)
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.full_name} ({f.employee_id}) · {f.department || 'Faculty'}
                        </option>
                      ))}
                  </select>
                  <span style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>
                    The substitute will be authorized to punch in for this lecture session. Clash prevention ensures the substitute is free at this slot.
                  </span>
                </div>
              </div>

              <div className="admin-modal-footer">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setSubModalLecture(null)}
                  disabled={subModalBusy}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="button button-primary"
                  style={{ background: '#7c3aed' }}
                  disabled={subModalBusy}
                >
                  {subModalBusy ? 'Saving...' : 'Confirm Assignment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: STATUS LIFECYCLE ================= */}
      {statusModalLecture && (
        <div className="admin-modal-backdrop">
          <div className="admin-modal" style={{ width: 'min(500px, 100%)' }}>
            <div className="admin-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Power size={18} style={{ color: '#2563eb' }} />
                <h3>Lecture Session Status</h3>
              </div>
              <button
                type="button"
                className="button-link"
                onClick={() => setStatusModalLecture(null)}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveStatus}>
              <div className="admin-modal-body">
                <p style={{ margin: '0 0 14px', fontSize: 12.5, color: '#475569' }}>
                  Update lifecycle state for <strong>{statusModalLecture.subject}</strong> on{' '}
                  {statusModalLecture.day_name} ({statusModalLecture.start_time}-{statusModalLecture.end_time}).
                </p>

                <div className="admin-form-group">
                  <label className="admin-form-label">Session Status</label>
                  <select
                    className="admin-select"
                    value={targetStatus}
                    onChange={(e) => setTargetStatus(e.target.value)}
                  >
                    <option value="scheduled">Scheduled (Upcoming)</option>
                    <option value="in_progress">In Progress (Active now)</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                    <option value="rescheduled">Rescheduled</option>
                  </select>
                </div>

                {targetStatus === 'cancelled' && (
                  <div className="admin-form-group">
                    <label className="admin-form-label">
                      Cancellation Reason <span className="text-red">*</span>
                    </label>
                    <textarea
                      className="admin-textarea"
                      rows={3}
                      placeholder="State reason for cancelling this lecture session..."
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      required
                    />
                  </div>
                )}
              </div>

              <div className="admin-modal-footer">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setStatusModalLecture(null)}
                  disabled={statusModalBusy}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="button button-primary"
                  disabled={statusModalBusy}
                >
                  {statusModalBusy ? 'Updating...' : 'Update Status'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: SEMESTER SCHEDULE PLANNER (BULK IMPORT) ================= */}
      {showBulkModal && (
        <div className="admin-modal-backdrop" onClick={() => setShowBulkModal(false)}>
          <div
            className="admin-modal"
            style={{ width: 'min(980px, 95vw)', maxHeight: '90vh', overflowY: 'auto' }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="admin-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <FileSpreadsheet size={22} style={{ color: '#0284c7' }} />
                <div>
                  <h3 style={{ margin: 0, fontSize: 17 }}>Semester Schedule Planner (Bulk Import)</h3>
                  <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748b' }}>
                    Bulk schedule lectures for visiting faculty members across exact dates. Users will only see their own assigned schedule.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="button-link"
                onClick={() => setShowBulkModal(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="admin-modal-body">
              {/* Mode Switcher Tabs */}
              <div style={{ display: 'flex', gap: 8, borderBottom: '1px solid #e2e8f0', paddingBottom: 12, marginBottom: 16 }}>
                <button
                  type="button"
                  className={`button ${bulkMode === 'excel' ? 'button-primary' : 'button-secondary'}`}
                  onClick={() => setBulkMode('excel')}
                  style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}
                >
                  <UploadCloud size={15} />
                  <span>Option 1: Excel Workbook Upload</span>
                </button>
                <button
                  type="button"
                  className={`button ${bulkMode === 'grid' ? 'button-primary' : 'button-secondary'}`}
                  onClick={() => setBulkMode('grid')}
                  style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}
                >
                  <FileSpreadsheet size={15} />
                  <span>Option 2: ✍️ In-App Multi-Row Table</span>
                </button>
              </div>

              {/* TAB 1: EXCEL WORKBOOK UPLOAD */}
              {bulkMode === 'excel' && (
                <div>
                  {/* Download Template Box */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 10, padding: '12px 16px', gap: 12, marginBottom: 16 }}>
                    <div>
                      <strong style={{ fontSize: 13, color: '#0369a1' }}>Need the schedule Excel template?</strong>
                      <p style={{ margin: '2px 0 0', fontSize: 12, color: '#0c4a6e' }}>
                        Columns: Date, Subject, Course, Start Time, End Time, Room, Faculty Employee ID
                      </p>
                    </div>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => void downloadScheduleExcelTemplate()}
                      style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, padding: '6px 12px', background: '#fff', borderColor: '#0284c7', color: '#0369a1', fontWeight: 600 }}
                    >
                      <Download size={14} />
                      <span>Download Excel Template</span>
                    </button>
                  </div>

                  {/* Fallback faculty selection when a row has no Employee ID */}
                  <div className="admin-form-group mb-4">
                    <label className="admin-form-label">
                      Default Visiting Faculty Member (Used if row has no Employee ID):
                    </label>
                    <select
                      className="admin-select"
                      value={bulkDefaultFacultyId}
                      onChange={(e) => setBulkDefaultFacultyId(e.target.value ? Number(e.target.value) : '')}
                    >
                      <option value="">-- Choose Default Faculty (Optional) --</option>
                      {facultyMembers.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.full_name} ({f.employee_id}) · {f.department || 'General'}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Dropzone */}
                  <div
                    style={{
                      border: '2px dashed #cbd5e1',
                      borderRadius: 12,
                      padding: '24px 16px',
                      textAlign: 'center',
                      background: '#f8fafc',
                      cursor: 'pointer',
                      marginBottom: 16,
                    }}
                    onClick={() => document.getElementById('admin-semester-excel')?.click()}
                  >
                    <input
                      id="admin-semester-excel"
                      type="file"
                      accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                      style={{ display: 'none' }}
                      onChange={(event) => void handleExcelFileSelect(event)}
                    />
                    <UploadCloud size={34} style={{ color: '#0284c7', marginBottom: 6 }} />
                    <h4 style={{ margin: '0 0 4px', fontSize: 14, color: '#1e293b' }}>
                      {excelFile ? `Selected: ${excelFile.name}` : 'Click to Browse or Drop your Excel Workbook'}
                    </h4>
                    <p style={{ margin: 0, fontSize: 12, color: '#64748b' }}>
                      Supports multi-faculty imports via "Faculty Employee ID" column or single faculty import
                    </p>
                  </div>

                  {/* Excel import validation errors */}
                  {excelErrors.length > 0 && (
                    <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '10px 14px', marginBottom: 14 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#b91c1c', fontWeight: 700, fontSize: 12.5, marginBottom: 4 }}>
                        <AlertTriangle size={15} />
                        <span>Warnings in Excel workbook:</span>
                      </div>
                      <ul style={{ margin: '0 0 0 18px', padding: 0, fontSize: 12, color: '#991b1b' }}>
                        {excelErrors.slice(0, 5).map((err, idx) => (
                          <li key={idx}>{err}</li>
                        ))}
                        {excelErrors.length > 5 && <li>...and {excelErrors.length - 5} more</li>}
                      </ul>
                    </div>
                  )}

                  {/* Preview Table */}
                  {excelParsedRows.length > 0 && (
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                        <span style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>
                          📋 Parsed Schedule Preview ({excelParsedRows.length} lectures across {new Set(excelParsedRows.map((r) => r.date)).size} dates)
                        </span>
                        <button
                          type="button"
                          className="button-link"
                          onClick={() => {
                            setExcelFile(null)
                            setExcelParsedRows([])
                            setExcelErrors([])
                          }}
                          style={{ fontSize: 12, color: '#ef4444' }}
                        >
                          Clear File
                        </button>
                      </div>

                      <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: 8, marginBottom: 16 }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                          <thead>
                            <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left', color: '#64748b' }}>
                              <th style={{ padding: '6px 10px' }}>#</th>
                              <th style={{ padding: '6px 10px' }}>Date</th>
                              <th style={{ padding: '6px 10px' }}>Faculty / Employee ID</th>
                              <th style={{ padding: '6px 10px' }}>Subject</th>
                              <th style={{ padding: '6px 10px' }}>Course</th>
                              <th style={{ padding: '6px 10px' }}>Time</th>
                              <th style={{ padding: '6px 10px' }}>Room</th>
                            </tr>
                          </thead>
                          <tbody>
                            {excelParsedRows.map((row, idx) => (
                              <tr key={row.id || idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                <td style={{ padding: '6px 10px', color: '#94a3b8' }}>{idx + 1}</td>
                                <td style={{ padding: '6px 10px', fontWeight: 600, color: '#1e3a8a' }}>{row.date}</td>
                                <td style={{ padding: '6px 10px', color: '#0f172a', fontWeight: 600 }}>{row.employeeId || (bulkDefaultFacultyId ? `ID: ${bulkDefaultFacultyId}` : 'Default')}</td>
                                <td style={{ padding: '6px 10px', fontWeight: 600, color: '#0f172a' }}>{row.subject}</td>
                                <td style={{ padding: '6px 10px', color: '#64748b' }}>{row.course || '—'}</td>
                                <td style={{ padding: '6px 10px', color: '#334155' }}>{row.startTime} – {row.endTime}</td>
                                <td style={{ padding: '6px 10px', color: '#64748b' }}>{row.room || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                        <button
                          type="button"
                          className="button button-secondary"
                          onClick={() => setShowBulkModal(false)}
                          disabled={bulkBusy}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="button button-primary"
                          onClick={() => void handleBulkSubmit(excelParsedRows)}
                          disabled={bulkBusy}
                          style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}
                        >
                          <CheckCircle2 size={15} />
                          <span>{bulkBusy ? 'Importing…' : `Import All ${excelParsedRows.length} Lectures into Schedule`}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: IN-APP MULTI-ROW GRID */}
              {bulkMode === 'grid' && (
                <div>
                  {/* Default Faculty Chooser */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '10px 14px', marginBottom: 14 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 260 }}>
                      <span style={{ fontSize: 12, fontWeight: 600, color: '#334155', whiteSpace: 'nowrap' }}>Default Faculty:</span>
                      <select
                        className="admin-select"
                        style={{ fontSize: 12, padding: '4px 8px' }}
                        value={bulkDefaultFacultyId}
                        onChange={(e) => {
                          const val = e.target.value ? Number(e.target.value) : ''
                          setBulkDefaultFacultyId(val)
                          if (val) {
                            setGridRows((prev) => prev.map((r) => (!r.userId ? { ...r, userId: val } : r)))
                          }
                        }}
                      >
                        <option value="">-- Apply to all rows --</option>
                        {facultyMembers.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.full_name} ({f.employee_id}) · {f.department || 'General'}
                          </option>
                        ))}
                      </select>
                    </div>

                    <span style={{ fontSize: 12, color: '#64748b' }}>
                      💡 Use <strong>+7d</strong> to duplicate any row to the next week!
                    </span>
                  </div>

                  <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: 8, marginBottom: 14 }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, minWidth: 840 }}>
                      <thead>
                        <tr style={{ background: '#f1f5f9', borderBottom: '1px solid #cbd5e1', textAlign: 'left', color: '#475569' }}>
                          <th style={{ padding: '6px 8px', width: 30 }}>#</th>
                          <th style={{ padding: '6px 8px', width: 135 }}>Date</th>
                          <th style={{ padding: '6px 8px', width: 170 }}>Visiting Faculty</th>
                          <th style={{ padding: '6px 8px', minWidth: 160 }}>Subject Name</th>
                          <th style={{ padding: '6px 8px', width: 110 }}>Course</th>
                          <th style={{ padding: '6px 8px', width: 90 }}>Start</th>
                          <th style={{ padding: '6px 8px', width: 90 }}>End</th>
                          <th style={{ padding: '6px 8px', width: 85 }}>Room</th>
                          <th style={{ padding: '6px 8px', width: 95, textAlign: 'center' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {gridRows.map((row, idx) => (
                          <tr key={row.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '4px 8px', color: '#94a3b8' }}>{idx + 1}</td>
                            <td style={{ padding: '4px 8px' }}>
                              <input
                                type="date"
                                value={row.date}
                                onChange={(e) => handleUpdateGridRow(row.id, 'date', e.target.value)}
                                style={{ width: '100%', fontSize: 11.5, padding: '3px 5px', borderRadius: 5, border: '1px solid #cbd5e1' }}
                                required
                              />
                            </td>
                            <td style={{ padding: '4px 8px' }}>
                              <select
                                value={row.userId || ''}
                                onChange={(e) => handleUpdateGridRow(row.id, 'userId', e.target.value ? Number(e.target.value) : '')}
                                style={{ width: '100%', fontSize: 11.5, padding: '3px 5px', borderRadius: 5, border: '1px solid #cbd5e1' }}
                                required
                              >
                                <option value="">-- Select Faculty --</option>
                                {facultyMembers.map((f) => (
                                  <option key={f.id} value={f.id}>
                                    {f.full_name} ({f.employee_id})
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td style={{ padding: '4px 8px' }}>
                              <input
                                value={row.subject}
                                onChange={(e) => handleUpdateGridRow(row.id, 'subject', e.target.value)}
                                placeholder="e.g. Database Systems"
                                style={{ width: '100%', fontSize: 11.5, padding: '3px 5px', borderRadius: 5, border: '1px solid #cbd5e1' }}
                                required
                              />
                            </td>
                            <td style={{ padding: '4px 8px' }}>
                              <input
                                value={row.course}
                                onChange={(e) => handleUpdateGridRow(row.id, 'course', e.target.value)}
                                placeholder="e.g. BCA Sem 3"
                                style={{ width: '100%', fontSize: 11.5, padding: '3px 5px', borderRadius: 5, border: '1px solid #cbd5e1' }}
                              />
                            </td>
                            <td style={{ padding: '4px 8px' }}>
                              <input
                                type="time"
                                value={row.startTime}
                                onChange={(e) => handleUpdateGridRow(row.id, 'startTime', e.target.value)}
                                style={{ width: '100%', fontSize: 11.5, padding: '3px 5px', borderRadius: 5, border: '1px solid #cbd5e1' }}
                                required
                              />
                            </td>
                            <td style={{ padding: '4px 8px' }}>
                              <input
                                type="time"
                                value={row.endTime}
                                onChange={(e) => handleUpdateGridRow(row.id, 'endTime', e.target.value)}
                                style={{ width: '100%', fontSize: 11.5, padding: '3px 5px', borderRadius: 5, border: '1px solid #cbd5e1' }}
                                required
                              />
                            </td>
                            <td style={{ padding: '4px 8px' }}>
                              <input
                                value={row.room}
                                onChange={(e) => handleUpdateGridRow(row.id, 'room', e.target.value)}
                                placeholder="LH-101"
                                style={{ width: '100%', fontSize: 11.5, padding: '3px 5px', borderRadius: 5, border: '1px solid #cbd5e1' }}
                              />
                            </td>
                            <td style={{ padding: '4px 8px', textAlign: 'center' }}>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                                <button
                                  type="button"
                                  className="button-link"
                                  onClick={() => handleDuplicateRow(row)}
                                  title="Duplicate for next week (+7 days)"
                                  style={{ padding: '2px 5px', fontSize: 11, color: '#0284c7', background: '#f0f9ff', borderRadius: 4 }}
                                >
                                  <Copy size={12} />
                                  <span>+7d</span>
                                </button>
                                <button
                                  type="button"
                                  className="button-link"
                                  onClick={() => handleRemoveGridRow(row.id)}
                                  title="Remove row"
                                  disabled={gridRows.length <= 1}
                                  style={{ padding: '2px 5px', color: gridRows.length <= 1 ? '#cbd5e1' : '#ef4444' }}
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Toolbar */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 18 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={handleAddGridRow}
                        style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, padding: '5px 10px' }}
                      >
                        <Plus size={13} />
                        <span>+ Add Row</span>
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={handleDuplicateAllNextWeek}
                        style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, padding: '5px 10px' }}
                      >
                        <Copy size={13} />
                        <span>Duplicate All (+7 Days)</span>
                      </button>
                    </div>

                    <span style={{ fontSize: 12, color: '#64748b' }}>
                      {gridRows.filter((r) => r.subject.trim()).length} filled row{gridRows.filter((r) => r.subject.trim()).length === 1 ? '' : 's'}
                    </span>
                  </div>

                  {/* Footer */}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => setShowBulkModal(false)}
                      disabled={bulkBusy}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => void handleBulkSubmit(gridRows)}
                      disabled={bulkBusy || gridRows.filter((r) => r.subject.trim()).length === 0}
                      style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}
                    >
                      <CheckCircle2 size={15} />
                      <span>{bulkBusy ? 'Saving…' : `Save All (${gridRows.filter((r) => r.subject.trim()).length}) Lectures to Schedule`}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
