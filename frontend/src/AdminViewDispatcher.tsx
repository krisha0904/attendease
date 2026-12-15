import React from 'react'
import { AdminDashboardPage } from './AdminDashboardPage'
import { VisitingFacultyPage } from './VisitingFacultyPage'
import { FaceRegistrationPage } from './FaceRegistrationPage'
import { DepartmentManagementPage } from './DepartmentManagementPage'
import { CourseSubjectManagementPage } from './CourseSubjectManagementPage'
import { AcademicYearPage } from './AcademicYearPage'
import { LectureTimetablePage } from './LectureTimetablePage'
import { ClassroomManagementPage } from './ClassroomManagementPage'
import { HolidayManagementPage } from './HolidayManagementPage'
import { DailyAttendanceModule } from './DailyAttendanceModule'
import { AttendanceCorrectionsPage } from './AttendanceCorrectionsPage'
import { AvailabilityManagementPage } from './AvailabilityManagementPage'
import { SubstituteManagementPage } from './SubstituteManagementPage'
import { NotificationHubPage } from './NotificationHubPage'
import { ReportsAnalyticsPage } from './ReportsAnalyticsPage'
import { InstitutionSettingsPage } from './InstitutionSettingsPage'
import { AdminRolesPage } from './AdminRolesPage'
import { AuditLogsPage } from './AuditLogsPage'
import { LoginMonitoringPage } from './LoginMonitoringPage'
import { BackupRestorePage } from './BackupRestorePage'
import { ImportExportPage } from './ImportExportPage'
import { TimesheetPage } from './TimesheetPage'

interface AdminViewProps {
  page: string
  user?: any
  onNavigate: (page: string) => void
  existingComponents?: {
    dashboard?: React.ReactNode
    timetable?: React.ReactNode
    attendance?: React.ReactNode
    leave?: React.ReactNode
    approvals?: React.ReactNode
    reports?: React.ReactNode
    people?: React.ReactNode
    directory?: React.ReactNode
    notifications?: React.ReactNode
    additional_lectures?: React.ReactNode
  }
}

type WorkspaceTab = {
  key: string
  label: string
  matchKeys?: string[]
}

function AdminWorkspaceShell({
  tabs,
  currentPage,
  onNavigate,
  children,
}: {
  tabs: WorkspaceTab[]
  currentPage: string
  onNavigate: (page: string) => void
  children: React.ReactNode
}) {
  return (
    <div className="admin-workspace-shell">
      <div className="admin-workspace-tabs" role="tablist">
        {tabs.map((tab) => {
          const isActive = tab.key === currentPage || Boolean(tab.matchKeys?.includes(currentPage))
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`admin-workspace-tab ${isActive ? 'admin-workspace-tab-active' : ''}`}
              onClick={() => onNavigate(tab.key)}
            >
              {tab.label}
            </button>
          )
        })}
      </div>
      {children}
    </div>
  )
}

const FACULTY_TABS: WorkspaceTab[] = [
  { key: 'visiting_faculty', label: 'Visiting Faculty' },
  { key: 'availability', label: 'Faculty Availability' },
]

const DEPARTMENT_TABS: WorkspaceTab[] = [
  { key: 'departments', label: 'Departments' },
  { key: 'courses_subjects', label: 'Courses & Subjects' },
]

const TIMETABLE_TABS: WorkspaceTab[] = [
  { key: 'timetable', label: 'Lecture Timetable' },
  { key: 'classrooms', label: 'Classrooms' },
  { key: 'academic_years', label: 'Academic Years' },
  { key: 'holidays', label: 'Holidays' },
]

const ATTENDANCE_TABS: WorkspaceTab[] = [
  { key: 'attendance', label: 'Attendance Records' },
  { key: 'attendance_corrections', label: 'Corrections' },
  { key: 'additional_lectures', label: 'Additional Lectures' },
  { key: 'substitute_faculty', label: 'Substitute Faculty' },
]

const REPORTS_TABS: WorkspaceTab[] = [
  {
    key: 'reports',
    label: 'Attendance Audit & Payroll',
    matchKeys: ['attendance_audit', 'attendance_reports', 'attendance_report'],
  },
  { key: 'workload_payment', label: 'Workload & Honorarium' },
  { key: 'export_reports', label: 'Import & Export', matchKeys: ['import_export'] },
]

const SETTINGS_TABS: WorkspaceTab[] = [
  { key: 'institution_settings', label: 'Institution Settings' },
  { key: 'backup_restore', label: 'Backup & Restore' },
  { key: 'roles_permissions', label: 'Roles & Permissions' },
  { key: 'audit_logs', label: 'Audit Logs' },
  { key: 'login_monitoring', label: 'Login Monitoring' },
]

export function AdminViewDispatcher({
  page,
  user: _user,
  onNavigate,
  existingComponents = {},
}: AdminViewProps) {
  switch (page) {
    case 'dashboard':
      return <AdminDashboardPage onNavigate={onNavigate} />

    case 'visiting_faculty':
      return (
        <AdminWorkspaceShell tabs={FACULTY_TABS} currentPage={page} onNavigate={onNavigate}>
          <VisitingFacultyPage onNavigateToBiometrics={() => onNavigate('face_registration')} />
        </AdminWorkspaceShell>
      )

    case 'availability':
      return (
        <AdminWorkspaceShell tabs={FACULTY_TABS} currentPage={page} onNavigate={onNavigate}>
          <AvailabilityManagementPage />
        </AdminWorkspaceShell>
      )

    case 'face_registration':
      return <FaceRegistrationPage />

    case 'departments':
      return (
        <AdminWorkspaceShell tabs={DEPARTMENT_TABS} currentPage={page} onNavigate={onNavigate}>
          <DepartmentManagementPage />
        </AdminWorkspaceShell>
      )

    case 'courses_subjects':
      return (
        <AdminWorkspaceShell tabs={DEPARTMENT_TABS} currentPage={page} onNavigate={onNavigate}>
          <CourseSubjectManagementPage />
        </AdminWorkspaceShell>
      )

    case 'timetable':
      return (
        <AdminWorkspaceShell tabs={TIMETABLE_TABS} currentPage={page} onNavigate={onNavigate}>
          <LectureTimetablePage />
        </AdminWorkspaceShell>
      )

    case 'classrooms':
      return (
        <AdminWorkspaceShell tabs={TIMETABLE_TABS} currentPage={page} onNavigate={onNavigate}>
          <ClassroomManagementPage />
        </AdminWorkspaceShell>
      )

    case 'academic_years':
      return (
        <AdminWorkspaceShell tabs={TIMETABLE_TABS} currentPage={page} onNavigate={onNavigate}>
          <AcademicYearPage />
        </AdminWorkspaceShell>
      )

    case 'holidays':
      return (
        <AdminWorkspaceShell tabs={TIMETABLE_TABS} currentPage={page} onNavigate={onNavigate}>
          <HolidayManagementPage />
        </AdminWorkspaceShell>
      )

    case 'attendance':
      return (
        <AdminWorkspaceShell tabs={ATTENDANCE_TABS} currentPage={page} onNavigate={onNavigate}>
          <DailyAttendanceModule mode="admin" user={_user} />
        </AdminWorkspaceShell>
      )

    case 'attendance_corrections':
      return (
        <AdminWorkspaceShell tabs={ATTENDANCE_TABS} currentPage={page} onNavigate={onNavigate}>
          <AttendanceCorrectionsPage />
        </AdminWorkspaceShell>
      )

    case 'additional_lectures':
      return (
        <AdminWorkspaceShell tabs={ATTENDANCE_TABS} currentPage={page} onNavigate={onNavigate}>
          {existingComponents.additional_lectures ? <>{existingComponents.additional_lectures}</> : <AdminDashboardPage onNavigate={onNavigate} />}
        </AdminWorkspaceShell>
      )

    case 'substitute_faculty':
      return (
        <AdminWorkspaceShell tabs={ATTENDANCE_TABS} currentPage={page} onNavigate={onNavigate}>
          <SubstituteManagementPage onNavigateToTimetable={() => onNavigate('timetable')} />
        </AdminWorkspaceShell>
      )

    case 'notifications':
      return <NotificationHubPage />

    case 'timesheet':
      return <TimesheetPage isAdmin />

    case 'reports':
    case 'attendance_audit':
    case 'attendance_reports':
    case 'attendance_report':
      return (
        <AdminWorkspaceShell tabs={REPORTS_TABS} currentPage={page} onNavigate={onNavigate}>
          <ReportsAnalyticsPage key={page} initialTab="audit" />
        </AdminWorkspaceShell>
      )

    case 'workload_payment':
      return (
        <AdminWorkspaceShell tabs={REPORTS_TABS} currentPage={page} onNavigate={onNavigate}>
          <ReportsAnalyticsPage key={page} initialTab="honorarium" />
        </AdminWorkspaceShell>
      )

    case 'export_reports':
    case 'import_export':
      return (
        <AdminWorkspaceShell tabs={REPORTS_TABS} currentPage={page} onNavigate={onNavigate}>
          <ImportExportPage />
        </AdminWorkspaceShell>
      )

    case 'institution_settings':
      return (
        <AdminWorkspaceShell tabs={SETTINGS_TABS} currentPage={page} onNavigate={onNavigate}>
          <InstitutionSettingsPage />
        </AdminWorkspaceShell>
      )

    case 'backup_restore':
      return (
        <AdminWorkspaceShell tabs={SETTINGS_TABS} currentPage={page} onNavigate={onNavigate}>
          <BackupRestorePage />
        </AdminWorkspaceShell>
      )

    case 'roles_permissions':
      return (
        <AdminWorkspaceShell tabs={SETTINGS_TABS} currentPage={page} onNavigate={onNavigate}>
          <AdminRolesPage />
        </AdminWorkspaceShell>
      )

    case 'audit_logs':
      return (
        <AdminWorkspaceShell tabs={SETTINGS_TABS} currentPage={page} onNavigate={onNavigate}>
          <AuditLogsPage />
        </AdminWorkspaceShell>
      )

    case 'login_monitoring':
      return (
        <AdminWorkspaceShell tabs={SETTINGS_TABS} currentPage={page} onNavigate={onNavigate}>
          <LoginMonitoringPage />
        </AdminWorkspaceShell>
      )

    default:
      return <AdminDashboardPage onNavigate={onNavigate} />
  }
}
