import React, { useState } from 'react'
import {
  AlertCircle,
  ArrowDownToLine,
  CheckCircle2,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Upload,
  Users,
} from 'lucide-react'
import { AdminPageScaffold } from './AdminComponents'
import { api, errorMessage } from './api'

interface ImportRow {
  full_name: string
  email: string
  employee_id?: string
  department_code?: string
  phone?: string
  designation?: string
}

export function ImportExportPage() {
  const [parsedRows, setParsedRows] = useState<ImportRow[]>([])
  const [selectedFile, setSelectedFile] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [importResult, setImportResult] = useState<any | null>(null)
  const [error, setError] = useState<string | null>(null)

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setError(null)
    setImportResult(null)
    setParsedRows([])
    setSelectedFile(file.name)
    try {
      const response = await api.post<{ rows: ImportRow[] }>('/admin/import/faculty/preview', file, {
        headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
      })
      setParsedRows(response.data.rows)
      if (!response.data.rows.length) setError('The Excel workbook contains no faculty records.')
    } catch (err) {
      setSelectedFile(null)
      setError(errorMessage(err))
    }
    e.target.value = ''
  }

  const handleDownloadTemplate = async () => {
    try {
      const response = await api.get('/admin/import/faculty/template.xlsx', { responseType: 'blob' })
      const url = window.URL.createObjectURL(response.data)
      const link = document.createElement('a')
      link.href = url
      link.download = 'faculty_import_template.xlsx'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
    } catch (err) {
      setError('Template download failed: ' + errorMessage(err))
    }
  }

  const handleImportSubmit = async () => {
    if (parsedRows.length === 0) return
    setImporting(true)
    setError(null)
    setImportResult(null)

    try {
      const res = await api.post('/admin/import/faculty', { rows: parsedRows })
      setImportResult(res.data)
      setParsedRows([])
      setSelectedFile(null)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setImporting(false)
    }
  }

  const handleDownloadExport = async (dataset: string, defaultName: string, format: 'xlsx' | 'pdf') => {
    try {
      const endpoint =
        dataset === 'honorarium'
          ? `/admin/reports/honorarium/export.${format}`
          : `/admin/export/${dataset}.${format}`
      const res = await api.get(endpoint, { responseType: 'blob' })
      const url = window.URL.createObjectURL(new Blob([res.data]))
      const link = document.createElement('a')
      link.href = url
      link.setAttribute('download', `${defaultName}_${new Date().toISOString().split('T')[0]}.${format}`)
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
    } catch (err) {
      setError('Export failed: ' + errorMessage(err))
    }
  }

  return (
    <AdminPageScaffold
      title="Import & Export Management"
      eyebrow="BULK DATA OPERATIONS"
      description="Preview and import faculty records, or export institutional data for reporting and audits."
      stats={[
        { label: 'Import Validation', value: 'Strict Check', note: 'Duplicate Email & ID Guard', icon: FileSpreadsheet },
        { label: 'Export Formats', value: 'Excel & PDF', note: 'Authenticated reports', icon: Download },
        { label: 'Batch Capacity', value: '500 Records', note: 'Transactional Atomic Load', icon: Users },
      ]}
    >
      {error && (
        <div className="banner banner-error mb-4">
          <AlertCircle size={18} />
          <div>{error}</div>
        </div>
      )}

      {importResult && (
        <div className="banner banner-success mb-4 flex-col items-start gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={18} />
            <strong>{importResult.message}</strong>
          </div>
          {importResult.errors && importResult.errors.length > 0 && (
            <div className="text-xs bg-white/70 p-2 rounded w-full border border-green-200 mt-2">
              <span className="font-semibold text-gray-700">Notice on skipped rows:</span>
              <ul className="list-disc pl-4 mt-1 space-y-0.5 text-gray-600">
                {importResult.errors.map((err: string, i: number) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <div className="admin-two-col-grid">
        {/* Bulk Import Column */}
        <div className="panel">
          <div className="panel-heading">
            <div>
              <h3>Import Visiting Faculty (Excel)</h3>
              <p className="muted">Upload an Excel workbook with validation, duplicate protection, and automated role assignment.</p>
            </div>
          </div>

          <div className="space-y-4">
            <div className="import-box">
              <FileSpreadsheet size={36} className="text-muted mb-2" />
              <p>Select an Excel workbook containing faculty records</p>
              <input
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={handleFileUpload}
                className="hidden"
                id="faculty-excel-upload"
              />
              <label htmlFor="faculty-excel-upload" className="button button-primary cursor-pointer mt-2 inline-flex items-center gap-2">
                <Upload size={14} /> Select Excel File
              </label>
            </div>

            <div className="flex items-center justify-between pt-2">
              <span className="text-xs text-muted">{selectedFile ? `Selected: ${selectedFile}` : 'Use the provided Excel template for the required columns.'}</span>
              <button
                type="button"
                className="button button-secondary text-xs"
                onClick={() => void handleDownloadTemplate()}
              >
                <Download size={13} /> Download Excel Template
              </button>
            </div>

            {parsedRows.length > 0 && (
              <div className="mt-4 pt-4 border-t border-gray-100">
                <div className="flex justify-between items-center mb-2">
                  <h4 className="text-xs font-semibold uppercase text-muted">
                    Preview Data ({parsedRows.length} Rows Ready)
                  </h4>
                  <button
                    className="button button-primary button-sm"
                    onClick={handleImportSubmit}
                    disabled={importing}
                  >
                    <ArrowDownToLine size={13} /> {importing ? 'Importing Batch...' : 'Confirm & Ingest Batch'}
                  </button>
                </div>
                <div className="table-scroll max-h-48 border border-gray-100 rounded">
                  <table className="admin-data-table text-xs">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Email</th>
                        <th>Emp ID</th>
                        <th>Dept</th>
                        <th>Designation</th>
                      </tr>
                    </thead>
                    <tbody>
                      {parsedRows.slice(0, 10).map((r, idx) => (
                        <tr key={idx}>
                          <td>{r.full_name}</td>
                          <td>{r.email}</td>
                          <td>{r.employee_id || 'Auto-Gen'}</td>
                          <td>{r.department_code || 'General'}</td>
                          <td>{r.designation || 'Visiting Faculty'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {parsedRows.length > 10 && (
                  <p className="text-xs text-muted text-center mt-1">
                    Showing first 10 of {parsedRows.length} rows.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Institutional Export Column */}
        <div className="panel">
          <div className="panel-heading">
            <div>
              <h3>Export Institutional Master Records</h3>
              <p className="muted">Download institutional data for reporting and audits in Excel format.</p>
            </div>
          </div>

          <div className="space-y-4 pt-2">
            <div className="import-export-action">
              <div className="import-export-action-copy">
                <div className="p-2 rounded bg-blue-50 text-blue-600">
                  <Users size={20} />
                </div>
                <div>
                  <strong>Visiting Faculty Directory</strong>
                  <p className="text-xs text-muted">Full faculty roster, departments, contact info, biometric enrolment.</p>
                </div>
              </div>
              <div className="admin-actions-row">
                <button className="button button-secondary button-sm" onClick={() => void handleDownloadExport('faculty', 'faculty_directory', 'pdf')}>
                  <Download size={13} /> PDF
                </button>
                <button className="button button-secondary button-sm" onClick={() => void handleDownloadExport('faculty', 'faculty_directory', 'xlsx')}>
                  <Download size={13} /> Excel
                </button>
              </div>
            </div>

            <div className="import-export-action">
              <div className="import-export-action-copy">
                <div className="p-2 rounded bg-emerald-50 text-emerald-600">
                  <FileSpreadsheet size={20} />
                </div>
                <div>
                  <strong>Master Attendance Records</strong>
                  <p className="text-xs text-muted">Delivered lecture timestamps, teaching hours, biometric and GPS proofs.</p>
                </div>
              </div>
              <div className="admin-actions-row">
                <button className="button button-secondary button-sm" onClick={() => void handleDownloadExport('attendance', 'master_attendance', 'pdf')}>
                  <Download size={13} /> PDF
                </button>
                <button className="button button-secondary button-sm" onClick={() => void handleDownloadExport('attendance', 'master_attendance', 'xlsx')}>
                  <Download size={13} /> Excel
                </button>
              </div>
            </div>

            <div className="import-export-action">
              <div className="import-export-action-copy">
                <div className="p-2 rounded bg-amber-50 text-amber-600">
                  <FileText size={20} />
                </div>
                <div>
                  <strong>Honorarium & Settlement Audit</strong>
                  <p className="text-xs text-muted">Billing statements, verified taught hours, hourly rate matrix, clearances.</p>
                </div>
              </div>
              <div className="admin-actions-row">
                <button className="button button-secondary button-sm" onClick={() => void handleDownloadExport('honorarium', 'honorarium_statement', 'pdf')}>
                  <Download size={13} /> PDF
                </button>
                <button className="button button-secondary button-sm" onClick={() => void handleDownloadExport('honorarium', 'honorarium_statement', 'xlsx')}>
                  <Download size={13} /> Excel
                </button>
              </div>
            </div>

            <div className="import-export-action">
              <div className="import-export-action-copy">
                <div className="p-2 rounded bg-purple-50 text-purple-600">
                  <FileCheck2 size={20} />
                </div>
                <div>
                  <strong>System Security & Audit Trail</strong>
                  <p className="text-xs text-muted">Chronological administrative action events, IPs, and timestamps.</p>
                </div>
              </div>
              <div className="admin-actions-row">
                <button className="button button-secondary button-sm" onClick={() => void handleDownloadExport('audit_logs', 'system_audit_trail', 'pdf')}>
                  <Download size={13} /> PDF
                </button>
                <button className="button button-secondary button-sm" onClick={() => void handleDownloadExport('audit_logs', 'system_audit_trail', 'xlsx')}>
                  <Download size={13} /> Excel
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </AdminPageScaffold>
  )
}
