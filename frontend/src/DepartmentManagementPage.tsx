import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Edit3,
  RefreshCw,
  Search,
  Shield,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { api, errorMessage, fetchJson } from './api'

interface DepartmentItem {
  id: number
  name: string
  code: string
  description: string
  is_active: boolean
  latitude: number | null
  longitude: number | null
  geofence_radius: number | null
  min_gps_accuracy: number | null
  hod_id: number | null
  hod_name: string | null
  hod_email: string | null
  faculty_count: number
  course_count: number
  subject_count: number
  created_at: string | null
}

interface FacultyMember {
  id: number
  employee_id: string
  full_name: string
  email: string
  phone: string | null
  designation: string | null
  role: string
  is_hod: boolean
  account_status: string
  face_enrollment_status: string
}

export function DepartmentManagementPage() {
  const [csDept, setCsDept] = useState<DepartmentItem | null>(null)
  const [departments, setDepartments] = useState<DepartmentItem[]>([])
  const [selectedDepartmentId, setSelectedDepartmentId] = useState<number | ''>('')
  const [deptFaculty, setDeptFaculty] = useState<FacultyMember[]>([])
  const [allFaculty, setAllFaculty] = useState<Array<{ id: number; full_name: string; employee_id: string }>>([])
  const [loading, setLoading] = useState(true)
  const [facultyLoading, setFacultyLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const [showEditModal, setShowEditModal] = useState(false)
  const [formName, setFormName] = useState('')
  const [formCode, setFormCode] = useState('')
  const [formDescription, setFormDescription] = useState('')
  const [formHodId, setFormHodId] = useState<number | ''>('')
  const [formIsActive, setFormIsActive] = useState(true)
  const [formLatitude, setFormLatitude] = useState('')
  const [formLongitude, setFormLongitude] = useState('')
  const [formGeofenceRadius, setFormGeofenceRadius] = useState('')
  const [formMinGpsAccuracy, setFormMinGpsAccuracy] = useState('')
  const [formBusy, setFormBusy] = useState(false)

  const [showAssignPicker, setShowAssignPicker] = useState(false)
  const [selectedFacultyToAssign, setSelectedFacultyToAssign] = useState<number | ''>('')

  const loadDepartmentWorkspace = useCallback(async () => {
    setLoading(true)
    try {
      const [deptRes, facRes] = await Promise.all([
        fetchJson<{ items: DepartmentItem[] }>('/admin/academic/departments', { status_filter: 'all' }),
        fetchJson<{ items: Array<{ id: number; full_name: string; employee_id: string }> }>('/admin/faculty?limit=200'),
      ])
      setAllFaculty(facRes.items || [])

      const list = deptRes.items || []
      setDepartments(list)
      const target =
        list.find((d) => d.id === selectedDepartmentId) ||
        list.find(
          (d) =>
            d.code?.toUpperCase() === 'CSE' ||
            d.code?.toUpperCase() === 'CS' ||
            d.name.toLowerCase().includes('computer science'),
        ) ||
        list[0] ||
        null

      setSelectedDepartmentId(target?.id ?? '')
      setCsDept(target)
      if (target) {
        setFacultyLoading(true)
        const roster = await fetchJson<FacultyMember[]>(`/admin/academic/departments/${target.id}/faculty`)
        setDeptFaculty(roster || [])
        setFacultyLoading(false)
      } else {
        setDeptFaculty([])
      }
    } catch (err) {
      setFeedback({ type: 'error', message: errorMessage(err) })
    } finally {
      setLoading(false)
      setFacultyLoading(false)
    }
  }, [selectedDepartmentId])

  useEffect(() => {
    void loadDepartmentWorkspace()
  }, [loadDepartmentWorkspace])

  const openEditModal = () => {
    if (!csDept) return
    setFormName(csDept.name)
    setFormCode(csDept.code)
    setFormDescription(csDept.description || '')
    setFormHodId(csDept.hod_id || '')
    setFormIsActive(csDept.is_active)
    setFormLatitude(csDept.latitude === null ? '' : String(csDept.latitude))
    setFormLongitude(csDept.longitude === null ? '' : String(csDept.longitude))
    setFormGeofenceRadius(csDept.geofence_radius === null ? '' : String(csDept.geofence_radius))
    setFormMinGpsAccuracy(csDept.min_gps_accuracy === null ? '' : String(csDept.min_gps_accuracy))
    setShowEditModal(true)
  }

  const handleSaveDepartment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!csDept || !formName.trim() || !formCode.trim()) return
    const geofenceValues = [formLatitude, formLongitude, formGeofenceRadius, formMinGpsAccuracy]
    const hasGeofenceValue = geofenceValues.some((value) => value.trim() !== '')
    const hasCompleteGeofence = geofenceValues.every((value) => value.trim() !== '')
    if (hasGeofenceValue && !hasCompleteGeofence) {
      setFeedback({ type: 'error', message: 'Enter all four department geofence values, or leave all four blank.' })
      return
    }
    setFormBusy(true)
    try {
      await api.put(`/admin/academic/departments/${csDept.id}`, {
        name: formName.trim(),
        code: formCode.trim().toUpperCase(),
        description: formDescription.trim() || null,
        hod_id: formHodId === '' ? 0 : Number(formHodId),
        is_active: formIsActive,
        latitude: hasCompleteGeofence ? Number(formLatitude) : null,
        longitude: hasCompleteGeofence ? Number(formLongitude) : null,
        geofence_radius: hasCompleteGeofence ? Number(formGeofenceRadius) : null,
        min_gps_accuracy: hasCompleteGeofence ? Number(formMinGpsAccuracy) : null,
      })
      setFeedback({ type: 'success', message: `${formName.trim()} updated successfully.` })
      setShowEditModal(false)
      await loadDepartmentWorkspace()
    } catch (err) {
      setFeedback({ type: 'error', message: errorMessage(err) })
    } finally {
      setFormBusy(false)
    }
  }

  const handleAssignFaculty = async () => {
    if (!csDept || !selectedFacultyToAssign) return
    try {
      await api.post(`/admin/academic/departments/${csDept.id}/assign-faculty`, {
        faculty_ids: [Number(selectedFacultyToAssign)],
      })
      setSelectedFacultyToAssign('')
      setShowAssignPicker(false)
      setFeedback({ type: 'success', message: 'Faculty member assigned to Computer Science department.' })
      await loadDepartmentWorkspace()
    } catch (err) {
      setFeedback({ type: 'error', message: errorMessage(err) })
    }
  }

  const handleUnassignFaculty = async (facId: number, name: string) => {
    if (!csDept) return
    if (!confirm(`Remove ${name} from ${csDept.name}?`)) return
    try {
      await api.delete(`/admin/academic/departments/${csDept.id}/faculty/${facId}`)
      setFeedback({ type: 'success', message: `${name} removed from ${csDept.name}.` })
      await loadDepartmentWorkspace()
    } catch (err) {
      setFeedback({ type: 'error', message: errorMessage(err) })
    }
  }

  const filteredFaculty = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return deptFaculty
    return deptFaculty.filter((f) =>
      [f.full_name, f.employee_id, f.email, f.designation].some((v) => v && v.toLowerCase().includes(q)),
    )
  }, [deptFaculty, search])

  const unassignedCandidates = useMemo(
    () => allFaculty.filter((af) => !deptFaculty.some((df) => df.id === af.id)),
    [allFaculty, deptFaculty],
  )

  return (
    <div className="daily-att-page">
      {/* Header matching User Side */}
      <div className="daily-att-header">
        <div>
          <h1>Department Management</h1>
          <div className="daily-att-breadcrumb">
            <span>AttendEase</span>
            <span>&rsaquo;</span>
            <strong>{csDept?.name || 'Department'}</strong>
          </div>
        </div>

        <div className="daily-att-toolbar-right">
          {departments.length > 1 && (
            <select
              value={selectedDepartmentId}
              onChange={(e) => setSelectedDepartmentId(Number(e.target.value))}
              className="admin-select"
              aria-label="Select department"
            >
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </select>
          )}
          {csDept && (
            <button type="button" className="button button-primary button-sm" onClick={openEditModal}>
              <Edit3 size={14} /> Edit Department
            </button>
          )}
          <button
            type="button"
            className="button button-secondary button-sm"
            onClick={() => void loadDepartmentWorkspace()}
            disabled={loading}
          >
            <RefreshCw size={13} className={loading ? 'admin-spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      {feedback && (
        <div className={`notice notice-${feedback.type === 'success' ? 'success' : 'error'} mb-4`}>
          {feedback.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          <span>{feedback.message}</span>
          <button type="button" className="button-link ml-auto" onClick={() => setFeedback(null)}>
            <X size={14} />
          </button>
        </div>
      )}

      {/* Selected Department Banner Card */}
      {csDept && (
        <section className="ts-employee-card">
          <div className="ts-employee-left">
            <div className="ts-avatar">
              <Building2 size={20} />
            </div>
            <div>
              <div className="ts-employee-name">{csDept.name}</div>
              <div className="ts-employee-id">
                Department Code: {csDept.code} · {csDept.description || 'Computer Science & Engineering'}
              </div>
            </div>
          </div>

          <div className="ts-employee-meta">
            <div className="ts-meta-col">
              <span className="ts-meta-label">DEPARTMENT HEAD</span>
              <strong className="ts-meta-value">{csDept.hod_name || 'Unassigned'}</strong>
            </div>
            <div className="ts-meta-col">
              <span className="ts-meta-label">ASSIGNED FACULTY</span>
              <strong className="ts-meta-value">{deptFaculty.length} members</strong>
            </div>
            <div className="ts-meta-col">
              <span className="ts-meta-label">STATUS</span>
              <strong className="ts-meta-value" style={{ color: csDept.is_active ? '#15803d' : '#64748b' }}>
                {csDept.is_active ? 'Active' : 'Inactive'}
              </strong>
            </div>
          </div>
        </section>
      )}

      {/* KPI Cards */}
      <section className="ts-kpi-grid" style={{ marginBottom: '16px', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))' }}>
        <div className="ts-kpi-card">
          <div className="ts-kpi-left">
            <div className="ts-kpi-icon ts-kpi-icon-blue">
              <Building2 size={18} />
            </div>
            <div className="ts-kpi-copy">
              <div className="ts-kpi-label">Department</div>
              <div className="ts-kpi-sub">{csDept?.code || 'CSE'} · Dedicated admin scope</div>
            </div>
          </div>
          <div className="ts-kpi-val" style={{ fontSize: '15px' }}>
            {csDept?.is_active ? 'Active' : 'Inactive'}
          </div>
        </div>

        <div className="ts-kpi-card">
          <div className="ts-kpi-left">
            <div className="ts-kpi-icon" style={{ background: '#dcfce7', color: '#15803d' }}>
              <Users size={18} />
            </div>
            <div className="ts-kpi-copy">
              <div className="ts-kpi-label">Department Faculty</div>
              <div className="ts-kpi-sub">Assigned to {csDept?.code || 'CSE'}</div>
            </div>
          </div>
          <div className="ts-kpi-val">{deptFaculty.length}</div>
        </div>

        <div className="ts-kpi-card">
          <div className="ts-kpi-left">
            <div className="ts-kpi-icon ts-kpi-icon-amber">
              <Shield size={18} />
            </div>
            <div className="ts-kpi-copy">
              <div className="ts-kpi-label">Department Head</div>
              <div className="ts-kpi-sub">{csDept?.hod_email || 'No HOD assigned'}</div>
            </div>
          </div>
          <div className="ts-kpi-val" style={{ fontSize: '14px' }}>
            {csDept?.hod_name || 'Unassigned'}
          </div>
        </div>
      </section>

      {/* Toolbar: Search + Assign Faculty */}
      <div className="daily-att-toolbar">
        <div className="daily-att-search-wrap">
          <span className="daily-att-search-label">SEARCH DEPARTMENT FACULTY</span>
          <div className="daily-att-search-row">
            <input
              type="text"
              className="daily-att-search-input"
              placeholder="Search faculty name, ID, or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <span className="daily-att-icon-btn" aria-hidden="true">
              <Search size={16} />
            </span>
          </div>
        </div>

        <div className="daily-att-toolbar-right">
          {!showAssignPicker ? (
            <button
              type="button"
              className="button button-primary button-sm"
              onClick={() => setShowAssignPicker(true)}
              disabled={!csDept}
            >
              <UserPlus size={14} /> Assign Faculty
            </button>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <select
                value={selectedFacultyToAssign}
                onChange={(e) => setSelectedFacultyToAssign(e.target.value === '' ? '' : Number(e.target.value))}
                className="admin-select"
              >
                <option value="">Select faculty member...</option>
                {unassignedCandidates.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.full_name} ({f.employee_id})
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="button button-primary button-sm"
                disabled={!selectedFacultyToAssign}
                onClick={() => void handleAssignFaculty()}
              >
                Assign
              </button>
              <button
                type="button"
                className="button button-secondary button-sm"
                onClick={() => setShowAssignPicker(false)}
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Department Faculty Roster Table */}
      <div className="daily-att-card">
        <div className="table-scroll">
          <table className="daily-att-table">
            <thead>
              <tr>
                <th>FACULTY</th>
                <th>FACULTY ID</th>
                <th>DESIGNATION</th>
                <th>BIOMETRICS</th>
                <th>STATUS</th>
                <th style={{ textAlign: 'right' }}>ACTION</th>
              </tr>
            </thead>
            <tbody>
              {loading || facultyLoading ? (
                <tr>
                  <td colSpan={6} className="daily-att-empty">
                    <RefreshCw size={16} className="admin-spin" /> Loading department roster...
                  </td>
                </tr>
              ) : filteredFaculty.length === 0 ? (
                <tr>
                  <td colSpan={6} className="daily-att-empty">
                    No faculty members assigned to {csDept?.name || 'Computer Science'}.
                  </td>
                </tr>
              ) : (
                filteredFaculty.map((f) => (
                  <tr key={f.id} className="daily-att-row" style={{ cursor: 'default' }}>
                    <td>
                      <div className="daily-att-emp">
                        <div className="daily-att-avatar">
                          {f.full_name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <div className="daily-att-emp-name" style={{ textTransform: 'none' }}>
                            {f.full_name}
                          </div>
                          <div className="daily-att-sub">{f.email}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="faculty-code-tag">{f.employee_id}</span>
                    </td>
                    <td>
                      <div className="daily-att-metric" style={{ fontSize: '13px', fontWeight: 600 }}>
                        {f.designation || 'Visiting Faculty'}
                      </div>
                      {f.is_hod && <div className="daily-att-sub">Department Head</div>}
                    </td>
                    <td>
                      {f.face_enrollment_status === 'approved' ? (
                        <span className="daily-att-chip chip-success">Approved</span>
                      ) : f.face_enrollment_status === 'pending_approval' ? (
                        <span className="daily-att-chip chip-warning">Pending</span>
                      ) : (
                        <span className="daily-att-chip" style={{ background: '#f1f5f9', color: '#64748b' }}>
                          {f.face_enrollment_status.replaceAll('_', ' ')}
                        </span>
                      )}
                    </td>
                    <td>
                      <span className={`badge badge-${f.account_status === 'active' ? 'approved' : 'rejected'}`}>
                        {f.account_status}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="button button-danger button-sm"
                        onClick={() => void handleUnassignFaculty(f.id, f.full_name)}
                        title="Remove from department"
                      >
                        <UserMinus size={13} /> Remove
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="daily-att-footer">
          <div className="daily-att-sub">
            Showing {filteredFaculty.length} of {deptFaculty.length} faculty members
          </div>
          <div className="daily-att-sub">Department scope: {csDept?.name || 'Select a department'}</div>
        </div>
      </div>

      {/* Modal: Edit Department */}
      {showEditModal && csDept && (
        <div className="admin-modal-backdrop">
          <div className="admin-modal" style={{ maxWidth: 480 }}>
            <form onSubmit={handleSaveDepartment}>
              <div className="admin-modal-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div className="admin-avatar">
                    <Building2 size={18} />
                  </div>
                  <div>
                    <h3 className="m-0 text-base font-bold">Edit Department</h3>
                    <span className="text-xs text-muted">{csDept.name} details</span>
                  </div>
                </div>
                <button type="button" className="icon-button" onClick={() => setShowEditModal(false)}>
                  <X size={16} />
                </button>
              </div>

              <div className="admin-modal-body">
                <div className="admin-form-group">
                  <label className="admin-form-label">Department Name *</label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    className="admin-textarea"
                    style={{ minHeight: 38, resize: 'none' }}
                  />
                </div>

                <div className="admin-form-group">
                  <label className="admin-form-label">Department Code *</label>
                  <input
                    type="text"
                    required
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value.toUpperCase())}
                    className="admin-textarea"
                    style={{ minHeight: 38, resize: 'none', textTransform: 'uppercase', fontFamily: 'monospace' }}
                  />
                </div>

                <div className="admin-form-group">
                  <label className="admin-form-label">Department Head (HOD)</label>
                  <select
                    value={formHodId}
                    onChange={(e) => setFormHodId(e.target.value === '' ? '' : Number(e.target.value))}
                    className="admin-select"
                    style={{ width: '100%' }}
                  >
                    <option value="">— Unassigned —</option>
                    {allFaculty.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.full_name} ({f.employee_id})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="admin-form-group">
                  <label className="admin-form-label">Description</label>
                  <textarea
                    rows={3}
                    value={formDescription}
                    onChange={(e) => setFormDescription(e.target.value)}
                    className="admin-textarea"
                  />
                </div>

                <div className="admin-form-group">
                  <label className="admin-form-label">Department Punch Geofence</label>
                  <p className="text-xs text-muted">
                    Punch verification checks this department boundary only. Enter all values or leave them blank.
                  </p>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <input
                      type="number"
                      step="any"
                      min="-90"
                      max="90"
                      value={formLatitude}
                      onChange={(e) => setFormLatitude(e.target.value)}
                      className="admin-textarea"
                      placeholder="Latitude"
                      aria-label="Department latitude"
                    />
                    <input
                      type="number"
                      step="any"
                      min="-180"
                      max="180"
                      value={formLongitude}
                      onChange={(e) => setFormLongitude(e.target.value)}
                      className="admin-textarea"
                      placeholder="Longitude"
                      aria-label="Department longitude"
                    />
                    <input
                      type="number"
                      min="1"
                      max="5000"
                      value={formGeofenceRadius}
                      onChange={(e) => setFormGeofenceRadius(e.target.value)}
                      className="admin-textarea"
                      placeholder="Allowed radius (m)"
                      aria-label="Department geofence radius in meters"
                    />
                    <input
                      type="number"
                      min="1"
                      max="5000"
                      value={formMinGpsAccuracy}
                      onChange={(e) => setFormMinGpsAccuracy(e.target.value)}
                      className="admin-textarea"
                      placeholder="Max GPS accuracy (m)"
                      aria-label="Maximum GPS accuracy in meters"
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12 }}>
                  <input
                    type="checkbox"
                    id="deptIsActive"
                    checked={formIsActive}
                    onChange={(e) => setFormIsActive(e.target.checked)}
                  />
                  <label htmlFor="deptIsActive" style={{ fontSize: 12.5, fontWeight: 600, color: '#334155' }}>
                    Active Department
                  </label>
                </div>
              </div>

              <div className="admin-modal-footer">
                <button type="button" className="button button-secondary" onClick={() => setShowEditModal(false)}>
                  Cancel
                </button>
                <button type="submit" disabled={formBusy} className="button button-primary">
                  {formBusy ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
