import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Camera,
  Check,
  Clock3,
  Eye,
  MapPin,
  RefreshCw,
  Wifi,
  X,
  XCircle,
} from 'lucide-react'
import { api, errorMessage } from './api'
import { getLocation } from './App'
import { useBlinkCapture } from './useBlinkCapture'

export type PunchActionType = 'punch_in' | 'punch_out' | 'break_start' | 'break_end'

export interface PunchSuccessResult {
  action: PunchActionType
  subjectLabel?: string
  punch_in_time: string | null
  punch_out_time: string | null
  worked_minutes?: number
  face_verified?: boolean
  gps_verified?: boolean
}

interface LocationCheckResponse {
  campus_name: string
  campus_latitude: number
  campus_longitude: number
  location_name?: string
  location_type?: string
  geofence_radius: number
  min_gps_accuracy: number
  distance_m: number | null
  accuracy_m: number | null
  within_range: boolean
  accuracy_ok: boolean
  location_verified: boolean
  gps_required: boolean
  failure_reason: string | null
}

interface ChallengeResponse {
  challenge_token: string
  instruction: string
}

interface PunchVerificationModalProps {
  userFullName: string
  action: PunchActionType
  mode: 'lecture' | 'workday'
  subjectLabel?: string
  requireFace: boolean
  requireGps: boolean
  onCancel: () => void
  onComplete: (result: PunchSuccessResult) => void
  onSubmitPunch: (payload: {
    face_proof_token?: string
    latitude?: number
    longitude?: number
    accuracy?: number
    idempotency_key: string
  }) => Promise<PunchSuccessResult>
}

function getGreeting(): string {
  const hr = new Date().getHours()
  if (hr < 12) return 'Good Morning'
  if (hr < 17) return 'Good Afternoon'
  return 'Good Evening'
}

function getFirstName(fullName: string): string {
  const titles = new Set(['dr', 'dr.', 'prof', 'prof.', 'mr', 'mr.', 'mrs', 'mrs.', 'ms', 'ms.'])
  const parts = (fullName || 'Faculty').trim().split(/\s+/).filter((p) => !titles.has(p.toLowerCase()))
  return parts[0] || (fullName || 'Faculty').split(/\s+/)[0] || 'Faculty'
}

function formatPillDateTime(dateObj: Date): string {
  const timePart = dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const datePart = dateObj.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' })
  return `${timePart} · ${datePart}`
}

function formatTime24(isoOrTime: string | null | undefined): string {
  if (!isoOrTime) return '—'
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(isoOrTime)) {
    return isoOrTime.length === 5 ? `${isoOrTime}:00` : isoOrTime
  }
  const d = new Date(isoOrTime)
  if (Number.isNaN(d.getTime())) return isoOrTime
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
}

function formatCardDate(isoOrNull: string | null | undefined): string {
  const d = isoOrNull ? new Date(isoOrNull) : new Date()
  if (Number.isNaN(d.getTime())) {
    return new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
  }
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

function formatWorkingDuration(minutes = 0): string {
  const safe = Math.max(0, Math.round(minutes))
  const hrs = Math.floor(safe / 60)
  const mins = safe % 60
  return `${String(hrs).padStart(2, '0')} hr ${String(mins).padStart(2, '0')} min`
}

function actionHeading(action: PunchActionType): string {
  if (action === 'punch_in') return 'Punch In'
  if (action === 'punch_out') return 'Punch Out'
  if (action === 'break_start') return 'Break Start'
  return 'Break End'
}

function classifyValidationError(msg: string): { title: string; isLocationError: boolean } {
  const lower = msg.toLowerCase()
  if (lower.includes('enrollment') || lower.includes('enroll') || lower.includes('pending admin approval')) {
    return { title: 'Face Enrollment Required', isLocationError: false }
  }
  if (lower.includes('liveness') || lower.includes('challenge')) {
    return { title: 'Liveness Check Failed', isLocationError: false }
  }
  if (lower.includes('face') || lower.includes('match') || lower.includes('detect')) {
    return { title: 'Face Not Verified', isLocationError: false }
  }
  if (lower.includes('location') || lower.includes('geofence') || lower.includes('radius') || lower.includes('gps')) {
    return { title: 'Location Validation Failed', isLocationError: true }
  }
  return { title: 'Punch Validation Failed', isLocationError: false }
}

export function PunchVerificationModal({
  userFullName,
  action,
  mode,
  subjectLabel,
  requireFace,
  requireGps,
  onCancel,
  onComplete,
  onSubmitPunch,
}: PunchVerificationModalProps) {
  // Step 1: GPS Location verification (must pass before opening punching screen when requireGps is true)
  const [step, setStep] = useState<'location' | 'face' | 'success'>(() =>
    requireGps ? 'location' : requireFace ? 'face' : 'location'
  )
  const [nowClock, setNowClock] = useState<Date>(() => new Date())

  // Face punching & validation state (Step 2)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [challenge, setChallenge] = useState<ChallengeResponse | null>(null)
  const [capturePhase, setCapturePhase] = useState<'ready' | 'capturing' | 'captured' | 'verifying'>('ready')
  const [capturedFrames, setCapturedFrames] = useState<string[]>([])
  const [capturedImage, setCapturedImage] = useState<string>('')
  const [faceError, setFaceError] = useState<string>('')
  const [faceProofToken, setFaceProofToken] = useState<string | undefined>(undefined)

  // Location verification state (Step 1)
  const [coords, setCoords] = useState<{ latitude: number; longitude: number; accuracy: number } | null>(null)
  const [locCheck, setLocCheck] = useState<LocationCheckResponse | null>(null)
  const [locLoading, setLocLoading] = useState<boolean>(() => requireGps)
  const [locError, setLocError] = useState<string>('')
  const [submitting, setSubmitting] = useState<boolean>(false)
  const [locSecondsLeft, setLocSecondsLeft] = useState<number>(180)
  const [challengeRefreshing, setChallengeRefreshing] = useState<boolean>(false)

  // Step 3: Success state
  const [successResult, setSuccessResult] = useState<PunchSuccessResult | null>(null)
  const [closeSecondsLeft, setCloseSecondsLeft] = useState<number>(5)

  // Keep latest callbacks in refs so countdown timers do not reset on parent re-renders
  const onCancelRef = useRef(onCancel)
  const onCompleteRef = useRef(onComplete)
  const completedRef = useRef(false)
  useEffect(() => {
    onCancelRef.current = onCancel
    onCompleteRef.current = onComplete
  }, [onCancel, onComplete])

  const completeOnce = useCallback((result: PunchSuccessResult) => {
    if (completedRef.current) return
    completedRef.current = true
    onCompleteRef.current(result)
  }, [])

  const firstName = getFirstName(userFullName)
  const greeting = getGreeting()
  const actionLabel = actionHeading(action)
  const actionLower = actionLabel.toLowerCase()

  // Live clock tick
  useEffect(() => {
    const id = window.setInterval(() => setNowClock(new Date()), 10_000)
    return () => window.clearInterval(id)
  }, [])

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
  }, [])

  const handleBlinkCaptured = useCallback(
    (frames: string[]) => {
      stopCamera()
      setFaceError('')
      setFaceProofToken(undefined)
      setCapturedFrames(frames)
      setCapturedImage(frames[frames.length - 1])
      setCapturePhase('captured')
    },
    [stopCamera],
  )

  const handleBlinkError = useCallback((msg: string) => {
    setFaceError(msg)
    setCapturePhase('ready')
  }, [])

  const blinkActive =
    step === 'face' &&
    Boolean(challenge) &&
    !challengeRefreshing &&
    capturePhase === 'ready' &&
    !capturedImage

  const {
    blinkState,
    statusText: blinkStatusText,
    canManualFallback,
    triggerManualCapture,
    resetBlinkDetector,
  } = useBlinkCapture({
    active: blinkActive,
    videoRef,
    onCaptured: handleBlinkCaptured,
    onError: handleBlinkError,
  })

  const retakeFace = useCallback(() => {
    stopCamera()
    setFaceError('')
    setFaceProofToken(undefined)
    setCapturePhase('ready')
    setCapturedImage('')
    setCapturedFrames([])
    setChallenge(null)
    resetBlinkDetector()
    setChallengeRefreshing(true)
    const challengeAction = mode === 'lecture' && (action === 'punch_in' || action === 'punch_out')
      ? `lecture_${action}`
      : action

    api
      .post<ChallengeResponse>('/biometrics/challenge', { action: challengeAction })
      .then((res) => setChallenge(res.data))
      .catch((err) => setFaceError(errorMessage(err)))
      .finally(() => setChallengeRefreshing(false))

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setFaceError('Camera access is not available in this browser. Use a supported browser on localhost or HTTPS.')
      return
    }
    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      })
      .then((stream) => {
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          void videoRef.current.play().catch(() => {})
        }
      })
      .catch((err) => {
        setFaceError(err instanceof Error ? err.message : 'Camera access was denied.')
      })
  }, [action, mode, resetBlinkDetector, stopCamera])

  useEffect(() => {
    if (step !== 'face') {
      stopCamera()
      return
    }
    let active = true
    const challengeAction = mode === 'lecture' && (action === 'punch_in' || action === 'punch_out')
      ? `lecture_${action}`
      : action

    // Delay slightly so React StrictMode's immediate unmount cancels the duplicate request
    // instead of firing two concurrent /biometrics/challenge calls that invalidate each other.
    const challengeTimer = window.setTimeout(() => {
      if (!active) return
      api
        .post<ChallengeResponse>('/biometrics/challenge', { action: challengeAction })
        .then((res) => {
          if (active) setChallenge(res.data)
        })
        .catch((err) => {
          if (active) setFaceError(errorMessage(err))
        })
    }, 0)

    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        })
        .then((stream) => {
          if (!active) {
            stream.getTracks().forEach((t) => t.stop())
            return
          }
          streamRef.current = stream
          if (videoRef.current) {
            videoRef.current.srcObject = stream
            void videoRef.current.play().catch(() => {})
          }
        })
        .catch((err) => {
          if (active) setFaceError(err instanceof Error ? err.message : 'Camera access was denied.')
        })
    }

    return () => {
      active = false
      window.clearTimeout(challengeTimer)
      stopCamera()
    }
  }, [step, action, mode, stopCamera])

  // Ensure video element receives the active MediaStream after retakes or remounts
  useEffect(() => {
    if (step === 'face' && !capturedImage && videoRef.current && streamRef.current) {
      if (videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current
      }
      void videoRef.current.play().catch(() => {})
    }
  }, [step, capturedImage, capturePhase])

  const refreshLocation = useCallback(() => {
    setLocLoading(true)
    setLocError('')
    getLocation()
      .then(async (pos) => {
        setCoords(pos)
        const { data } = await api.post<LocationCheckResponse>('/attendance/location-check', {
          latitude: pos.latitude,
          longitude: pos.longitude,
          accuracy: pos.accuracy,
          action,
        })
        setLocCheck(data)
      })
      .catch((err) => {
        setLocCheck(null)
        setLocError(err instanceof Error ? err.message : errorMessage(err))
      })
      .finally(() => {
        setLocLoading(false)
      })
  }, [action])

  useEffect(() => {
    if (step !== 'location') return
    let active = true
    getLocation()
      .then(async (pos) => {
        if (!active) return
        setCoords(pos)
        const { data } = await api.post<LocationCheckResponse>('/attendance/location-check', {
          latitude: pos.latitude,
          longitude: pos.longitude,
          accuracy: pos.accuracy,
          action,
        })
        if (active) {
          setLocCheck(data)
          setLocError('')
        }
      })
      .catch((err) => {
        if (active) {
          setLocCheck(null)
          setLocError(err instanceof Error ? err.message : errorMessage(err))
        }
      })
      .finally(() => {
        if (active) setLocLoading(false)
      })
    return () => {
      active = false
    }
  }, [step, action])

  // Location verification countdown timer
  useEffect(() => {
    if (step !== 'location') return
    const timer = window.setInterval(() => {
      setLocSecondsLeft((prev) => {
        if (prev <= 1) {
          onCancelRef.current()
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [step])

  // Success auto-close countdown timer
  useEffect(() => {
    if (step !== 'success' || !successResult) return
    const timer = window.setInterval(() => {
      setCloseSecondsLeft((prev) => {
        if (prev <= 1) {
          completeOnce(successResult)
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [step, successResult, completeOnce])

  async function handleFinalSubmit(tokenOverride?: string) {
    setSubmitting(true)
    setLocError('')
    setFaceError('')
    try {
      const res = await onSubmitPunch({
        face_proof_token: tokenOverride ?? faceProofToken,
        latitude: coords?.latitude,
        longitude: coords?.longitude,
        accuracy: coords?.accuracy,
        idempotency_key: crypto.randomUUID(),
      })
      setSuccessResult(res)
      setCloseSecondsLeft(5)
      setStep('success')
    } catch (err) {
      const msg = errorMessage(err)
      if (step === 'face') {
        setFaceError(msg)
        setCapturePhase('captured')
      } else {
        setLocError(msg)
      }
    } finally {
      setSubmitting(false)
    }
  }

  function handleContinueFromLocation() {
    if (requireGps && (!locCheck?.location_verified || locLoading)) {
      setLocError('Please wait until your campus GPS location is verified.')
      return
    }
    if (requireFace) {
      setFaceError('')
      setFaceProofToken(undefined)
      setCapturedFrames([])
      setCapturedImage('')
      setCapturePhase('ready')
      setStep('face')
      return
    }
    void handleFinalSubmit()
  }

  async function handleContinueAfterFace() {
    if (capturedFrames.length < 4) {
      setFaceError('Please capture your photo first.')
      return
    }
    // If face step already verified for these frames (e.g. final punch submit retried), submit directly
    if (faceProofToken) {
      await handleFinalSubmit(faceProofToken)
      return
    }
    if (!challenge) {
      setFaceError('Verification challenge is refreshing. Please wait a moment or retake photo.')
      return
    }
    setFaceError('')
    setCapturePhase('verifying')
    const verifyAction = mode === 'lecture' && (action === 'punch_in' || action === 'punch_out')
      ? `lecture_${action}`
      : action

    let verifiedProofToken: string | undefined
    try {
      const { data } = await api.post<{
        verified: boolean
        face_proof_token: string
      }>('/biometrics/verify-face-step', {
        action: verifyAction,
        challenge_token: challenge.challenge_token,
        frames: capturedFrames,
        face_image_base64: capturedFrames[capturedFrames.length - 1],
      })
      verifiedProofToken = data.face_proof_token
      setFaceProofToken(verifiedProofToken)
    } catch (err) {
      setFaceError(errorMessage(err))
      setCapturePhase('captured')
      // Refresh the single-use liveness challenge so a subsequent retry doesn't reuse a burned token
      setChallenge(null)
      setChallengeRefreshing(true)
      try {
        const res = await api.post<ChallengeResponse>('/biometrics/challenge', { action: verifyAction })
        setChallenge(res.data)
      } catch {
        // User can tap Retake photo to acquire a new challenge cleanly
      } finally {
        setChallengeRefreshing(false)
      }
      return
    }

    await handleFinalSubmit(verifiedProofToken)
  }

  const mapEmbedUrl = coords
    ? `https://www.openstreetmap.org/export/embed.html?bbox=${coords.longitude - 0.0025}%2C${coords.latitude - 0.0018}%2C${coords.longitude + 0.0025}%2C${coords.latitude + 0.0018}&layer=mapnik&marker=${coords.latitude}%2C${coords.longitude}`
    : null

  const locMins = String(Math.floor(locSecondsLeft / 60)).padStart(2, '0')
  const locSecs = String(locSecondsLeft % 60).padStart(2, '0')
  const canConfirmLocation = !submitting && (requireGps ? !locLoading && Boolean(locCheck?.location_verified) : true)
  const faceValidationInfo = faceError ? classifyValidationError(faceError) : null

  return (
    <div className="pv-backdrop" role="dialog" aria-modal="true" aria-label="Attendance verification">
      {/* STEP 1: LOCATION VERIFICATION (must verify range before unlocking punch screen) */}
      {step === 'location' && (
        <section className="pv-loc-sheet">
          <div className="pv-sheet-handle" />
          <div className="pv-loc-header">
            <div className="pv-loc-title-group">
              <div className="pv-loc-badge">
                <MapPin size={18} />
              </div>
              <div>
                <h3 className="pv-loc-title">Step 1 · Location Verification</h3>
                <p className="pv-loc-sub">
                  {requireFace
                    ? `Verify department range first to unlock ${actionLabel}`
                    : `Confirming you are within department range for ${actionLabel}`}
                </p>
              </div>
            </div>
            <button type="button" className="pv-close-btn" onClick={onCancel} aria-label="Close">
              <X size={17} />
            </button>
          </div>

          <div className="pv-map-card">
            {mapEmbedUrl ? (
              <iframe
                title="Current location map"
                src={mapEmbedUrl}
                className="pv-map-iframe"
                loading="lazy"
              />
            ) : (
              <div className="pv-map-placeholder">
                <MapPin size={24} />
                <span>{locLoading ? 'Acquiring GPS coordinates…' : 'Waiting for GPS location'}</span>
              </div>
            )}
            <div className="pv-map-tag">Department Geofence</div>
            <button
              type="button"
              className="pv-map-refresh"
              onClick={refreshLocation}
              disabled={locLoading}
              title="Refresh GPS location"
              aria-label="Refresh GPS location"
            >
              <RefreshCw size={16} className={locLoading ? 'admin-spin' : ''} />
            </button>
          </div>

          <div className="pv-address-row">
            <MapPin size={15} className="pv-address-pin" />
            <span>
              {locCheck
                ? `${locCheck.location_name || locCheck.campus_name} · ${
                    locCheck.distance_m !== null ? `${locCheck.distance_m} m away` : 'Checking distance'
                  } (Allowed: ${Math.round(locCheck.geofence_radius)} m)`
                : coords
                ? `${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}`
                : 'Fetching current location coordinates…'}
            </span>
          </div>

          <div className="pv-loc-metrics">
            <div className="pv-loc-metric-card">
              <div className="pv-loc-metric-icon pv-icon-blue">
                <Wifi size={17} />
              </div>
              <div>
                <span className="pv-loc-metric-label">GPS Accuracy</span>
                <strong className="pv-loc-metric-val">
                  {locCheck?.accuracy_m !== null && locCheck?.accuracy_m !== undefined
                    ? `${locCheck.accuracy_m.toFixed(2)} m`
                    : coords
                    ? `${coords.accuracy.toFixed(2)} m`
                    : '—'}
                </strong>
              </div>
            </div>

            <div
              className={`pv-loc-metric-card ${
                locCheck
                  ? locCheck.location_verified
                    ? 'pv-metric-pass'
                    : 'pv-metric-fail'
                  : ''
              }`}
            >
              <div
                className={`pv-loc-metric-icon ${
                  locCheck?.location_verified ? 'pv-icon-green' : 'pv-icon-red'
                }`}
              >
                {locCheck?.location_verified ? <Check size={17} /> : <XCircle size={17} />}
              </div>
              <div>
                <span className="pv-loc-metric-label">Department Range</span>
                <strong
                  className={`pv-loc-metric-val ${
                    locCheck
                      ? locCheck.location_verified
                        ? 'pv-text-green'
                        : 'pv-text-red'
                      : ''
                  }`}
                >
                  {locLoading && !locCheck
                    ? 'Checking…'
                    : !locCheck && locError
                    ? 'Unavailable'
                    : locCheck?.location_verified
                    ? 'Within Range'
                    : locCheck && !locCheck.accuracy_ok
                    ? 'Accuracy Too Low'
                    : 'Out of Range'}
                </strong>
              </div>
            </div>
          </div>

          {(locError || locCheck?.failure_reason) && (
            <div className="pv-error-alert">
              <AlertCircle size={15} />
              <span>{locError || locCheck?.failure_reason}</span>
            </div>
          )}

          <div className="pv-timer-block">
            <div className="pv-timer-row">
              <span>
                <Clock3 size={13} /> Auto-closing in
              </span>
              <strong>
                {locMins}:{locSecs}
              </strong>
            </div>
            <div className="pv-progress-track">
              <div
                className="pv-progress-fill pv-progress-amber"
                style={{ width: `${Math.max(4, (locSecondsLeft / 180) * 100)}%` }}
              />
            </div>
          </div>

          <div className="pv-loc-actions">
            <button type="button" className="pv-cancel-btn" onClick={onCancel} disabled={submitting}>
              Cancel
            </button>
            <button
              type="button"
              className="pv-confirm-btn"
              disabled={!canConfirmLocation}
              onClick={handleContinueFromLocation}
            >
              {submitting
                ? 'Submitting…'
                : requireFace
                ? `Continue to ${actionLabel}`
                : `Confirm ${actionLabel}`}
            </button>
          </div>
        </section>
      )}

      {/* STEP 2: PUNCHING SCREEN (Face Capture + Post-Punch Validations) */}
      {step === 'face' && (
        <section className="pv-face-modal">
          <header className="pv-top-bar">
            <button
              type="button"
              className="pv-back-btn"
              onClick={() => {
                if (requireGps) {
                  setFaceError('')
                  setLocSecondsLeft(180)
                  setStep('location')
                } else {
                  onCancel()
                }
              }}
              aria-label={requireGps ? 'Back to GPS check' : 'Back'}
            >
              <ArrowLeft size={19} />
            </button>
            <h2 className="pv-top-title">
              {requireGps ? `Step 2 · ${actionLabel}` : 'Face Verification'}
            </h2>
            <button type="button" className="pv-close-btn" onClick={onCancel} aria-label="Close">
              <X size={17} />
            </button>
          </header>

          <div className="pv-face-body">
            <h3 className="pv-greeting">
              {greeting}, {firstName} <span aria-hidden="true">👋</span>
            </h3>
            <p className="pv-subtitle">
              Complete live face verification for {actionLower}
              {subjectLabel ? ` · ${subjectLabel}` : ''}
            </p>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', justifyContent: 'center', marginBottom: '10px' }}>
              <div className="pv-time-pill" style={{ marginBottom: 0 }}>
                <Clock3 size={14} className="pv-time-pill-icon" />
                <span>{formatPillDateTime(nowClock)}</span>
              </div>
              {requireGps && locCheck?.location_verified && (
                <div
                  className="pv-time-pill"
                  style={{
                    marginBottom: 0,
                    background: '#f0fdf4',
                    borderColor: '#bbf7d0',
                    color: '#15803d',
                  }}
                >
                  <Check size={13} />
                  <span>
                    GPS Verified{locCheck.distance_m !== null ? ` · ${locCheck.distance_m} m` : ''}
                  </span>
                </div>
              )}
            </div>

            {/* Rounded Camera Viewfinder with 4 Green Corner Brackets */}
            <div className="pv-camera-box">
              {capturedImage ? (
                <img src={capturedImage} alt="Captured face preview" className="pv-camera-media" />
              ) : (
                <video ref={videoRef} autoPlay playsInline muted className="pv-camera-media" />
              )}

              <span className="pv-corner pv-corner-tl" />
              <span className="pv-corner pv-corner-tr" />
              <span className="pv-corner pv-corner-bl" />
              <span className="pv-corner pv-corner-br" />

              {capturePhase === 'captured' || capturePhase === 'verifying' ? (
                <div className="pv-captured-badge" title="Live photo captured">
                  <Check size={18} strokeWidth={3} />
                </div>
              ) : (
                <div
                  className="pv-liveness-chip"
                  style={
                    blinkState === 'blink_detected'
                      ? { background: 'rgba(21, 128, 61, 0.92)' }
                      : blinkState === 'waiting_blink'
                      ? { background: 'rgba(2, 132, 199, 0.88)' }
                      : undefined
                  }
                >
                  <Eye size={13} />
                  <span>{blinkStatusText}</span>
                </div>
              )}
            </div>

            {faceError && faceValidationInfo && (
              <div className="pv-error-alert" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '6px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700 }}>
                  <AlertCircle size={15} />
                  <span>{faceValidationInfo.title}</span>
                </div>
                <span style={{ fontSize: '12px', lineHeight: 1.4 }}>{faceError}</span>
                {faceValidationInfo.isLocationError && requireGps && (
                  <button
                    type="button"
                    className="pv-retake-link"
                    style={{ marginTop: '2px', color: '#991b1b' }}
                    onClick={() => {
                      setFaceError('')
                      setLocSecondsLeft(180)
                      setStep('location')
                    }}
                  >
                    Re-verify GPS Location
                  </button>
                )}
              </div>
            )}

            {capturePhase === 'ready' || capturePhase === 'capturing' ? (
              <div className="pv-face-footer">
                <div className="pv-status-heading">
                  {blinkState === 'blink_detected' || capturePhase === 'capturing'
                    ? 'Blink Detected · Capturing Live Photo…'
                    : 'Blink Naturally to Capture'}
                </div>
                <p className="pv-status-sub">
                  {blinkState === 'waiting_blink'
                    ? 'Look at the camera inside the green frame and blink once — live photo captures automatically'
                    : blinkStatusText}
                </p>
                {canManualFallback ? (
                  <button
                    type="button"
                    className="pv-primary-btn"
                    disabled={capturePhase === 'capturing' || !challenge || challengeRefreshing}
                    onClick={() => void triggerManualCapture()}
                  >
                    <Camera size={16} />
                    <span>{capturePhase === 'capturing' ? 'Capturing…' : `Capture Manually for ${actionLabel}`}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="pv-primary-btn"
                    disabled
                    style={{ opacity: 0.82, cursor: 'default' }}
                  >
                    <Eye size={16} />
                    <span>
                      {blinkState === 'blink_detected'
                        ? 'Capturing Live Burst…'
                        : 'Waiting for Live Blink…'}
                    </span>
                  </button>
                )}
              </div>
            ) : (
              <div className="pv-face-footer">
                <div className="pv-status-heading">Live Photo Captured</div>
                <p className="pv-status-sub">Submit to run anti-spoof &amp; face match for {actionLower}</p>
                <button
                  type="button"
                  className="pv-primary-btn"
                  disabled={capturePhase === 'verifying' || submitting || challengeRefreshing}
                  onClick={() => void handleContinueAfterFace()}
                >
                  {capturePhase === 'verifying' || submitting
                    ? 'Validating & Submitting…'
                    : challengeRefreshing
                    ? 'Preparing Retry…'
                    : `Validate & ${actionLabel}`}
                </button>
                <button
                  type="button"
                  className="pv-retake-link"
                  disabled={capturePhase === 'verifying' || submitting}
                  onClick={retakeFace}
                >
                  Retake photo
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* STEP 3: SUCCESS CONFIRMATION MODAL (matches Screenshot 3 for both Punch In & Punch Out) */}
      {step === 'success' && successResult && (
        <section className="pv-success-card">
          <div className="pv-success-ring">
            <div className="pv-success-circle">
              <Check size={24} strokeWidth={3} />
            </div>
          </div>

          <h2 className="pv-success-title">
            {successResult.action === 'punch_in'
              ? 'Punched In Successfully'
              : successResult.action === 'punch_out'
              ? 'Punched Out Successfully'
              : `${actionLabel} Successful`}
          </h2>
          <p className="pv-success-sub">
            {successResult.action === 'punch_out'
              ? `Great work today, ${firstName}!`
              : `Session verified, ${firstName}!`}
          </p>

          <div className="pv-time-cards-row">
            <div className="pv-time-box pv-time-box-in">
              <div className="pv-time-box-label pv-label-in">
                <ArrowDownLeft size={13} /> PUNCH IN
              </div>
              <div className="pv-time-box-date">{formatCardDate(successResult.punch_in_time)}</div>
              <div className="pv-time-box-clock">{formatTime24(successResult.punch_in_time)}</div>
            </div>

            <div className="pv-time-box pv-time-box-out">
              <div className="pv-time-box-label pv-label-out">
                <ArrowUpRight size={13} /> PUNCH OUT
              </div>
              <div className="pv-time-box-date">
                {successResult.punch_out_time ? formatCardDate(successResult.punch_out_time) : 'Active Session'}
              </div>
              <div className="pv-time-box-clock">
                {successResult.punch_out_time ? formatTime24(successResult.punch_out_time) : 'In Progress'}
              </div>
            </div>
          </div>

          <div className="pv-summary-pill">
            <div className="pv-summary-pill-left">
              <span className="pv-summary-pill-icon">
                <Clock3 size={15} />
              </span>
              <span>{successResult.action === 'punch_out' ? 'Working Hours' : 'Verification Status'}</span>
            </div>
            <strong className="pv-summary-pill-val">
              {successResult.action === 'punch_out'
                ? formatWorkingDuration(successResult.worked_minutes)
                : `Face ${successResult.face_verified ? '✓' : '·'} GPS ${successResult.gps_verified ? '✓' : '·'}`}
            </strong>
          </div>

          <div className="pv-redirect-block">
            <div className="pv-redirect-row">
              <span>Redirecting to Dashboard</span>
              <span>Closing in {closeSecondsLeft}s</span>
            </div>
            <div className="pv-progress-track">
              <div
                className="pv-progress-fill pv-progress-green"
                style={{ width: `${(closeSecondsLeft / 5) * 100}%` }}
              />
            </div>
          </div>

          <button
            type="button"
            className="pv-home-btn"
            onClick={() => completeOnce(successResult)}
          >
            Back to Home
          </button>
        </section>
      )}
    </div>
  )
}

export default PunchVerificationModal
