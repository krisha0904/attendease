import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

export type BlinkCaptureState =
  | 'initializing'
  | 'calibrating'
  | 'waiting_blink'
  | 'blink_detected'
  | 'motion_warning'
  | 'low_light'
  | 'captured'

const ANALYSIS_W = 160
const ANALYSIS_H = 120
const TICK_MS = 70
const FALLBACK_DELAY_MS = 7500

function grabJpegFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  quality = 0.82,
): string | null {
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return null
  }
  if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
  }
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', quality)
}

function measureFaceStats(gray: Uint8Array) {
  let sum = 0
  let sumSq = 0
  let count = 0
  for (let y = 16; y < 104; y += 2) {
    const row = y * ANALYSIS_W
    for (let x = 38; x < 122; x += 2) {
      const v = gray[row + x]
      sum += v
      sumSq += v * v
      count += 1
    }
  }
  const mean = sum / count
  const variance = Math.max(0, sumSq / count - mean * mean)
  return { mean, std: Math.sqrt(variance) }
}

function eyeWindowMetrics(gray: Uint8Array, y0: number) {
  let vertContrast = 0
  let pixelCount = 0
  let eyeSum = 0
  let darkSum = 0
  let darkCount = 0

  // Left eye [48..74], Right eye [86..112]
  const bands: [number, number][] = [
    [48, 74],
    [86, 112],
  ]
  for (const [xStart, xEnd] of bands) {
    for (let y = y0; y < y0 + 11; y += 1) {
      const row = y * ANALYSIS_W
      const rowNext = (y + 2) * ANALYSIS_W
      for (let x = xStart; x < xEnd; x += 1) {
        const val = gray[row + x]
        const below = gray[rowNext + x]
        vertContrast += Math.abs(val - below)
        eyeSum += val
        pixelCount += 1
        if (y >= y0 + 2 && y <= y0 + 8 && x >= xStart + 4 && x < xEnd - 4) {
          darkSum += val
          darkCount += 1
        }
      }
    }
  }

  // Cheek reference band immediately beneath the eyes
  const cheekY0 = Math.min(ANALYSIS_H - 12, y0 + 18)
  let cheekSum = 0
  let cheekCount = 0
  for (let y = cheekY0; y < cheekY0 + 8; y += 1) {
    const row = y * ANALYSIS_W
    for (let x = 52; x < 108; x += 2) {
      cheekSum += gray[row + x]
      cheekCount += 1
    }
  }

  const cheekMean = cheekCount > 0 ? cheekSum / cheekCount : 120
  const eyeCenterMean = darkCount > 0 ? darkSum / darkCount : eyeSum / Math.max(1, pixelCount)
  const normScale = Math.max(18, cheekMean * 0.25)
  const contrastScore = (vertContrast / Math.max(1, pixelCount)) / normScale
  const darknessScore = Math.max(0, cheekMean - eyeCenterMean) / normScale

  return {
    y0,
    cheekMean,
    contrastScore,
    locateScore: contrastScore + darknessScore * 0.45,
  }
}

function locateBestEyeBand(gray: Uint8Array): ReturnType<typeof eyeWindowMetrics> {
  let best = eyeWindowMetrics(gray, 40)
  for (let y0 = 26; y0 <= 54; y0 += 2) {
    const m = eyeWindowMetrics(gray, y0)
    if (m.locateScore > best.locateScore) {
      best = m
    }
  }
  return best
}

function compareRegions(gray: Uint8Array, base: Float32Array, y0: number, exposureShift: number) {
  let eyeDiff = 0
  let eyeCount = 0
  const bands: [number, number][] = [
    [48, 74],
    [86, 112],
  ]
  for (const [xStart, xEnd] of bands) {
    for (let y = y0; y < y0 + 11; y += 1) {
      const row = y * ANALYSIS_W
      for (let x = xStart; x < xEnd; x += 1) {
        const idx = row + x
        eyeDiff += Math.abs(gray[idx] - exposureShift - base[idx])
        eyeCount += 1
      }
    }
  }

  const cheekY0 = Math.min(ANALYSIS_H - 12, y0 + 18)
  let cheekDiff = 0
  let cheekCount = 0
  for (let y = cheekY0; y < cheekY0 + 8; y += 1) {
    const row = y * ANALYSIS_W
    for (let x = 52; x < 108; x += 2) {
      const idx = row + x
      cheekDiff += Math.abs(gray[idx] - exposureShift - base[idx])
      cheekCount += 1
    }
  }

  return {
    eyeDiff: eyeDiff / Math.max(1, eyeCount),
    cheekDiff: cheekDiff / Math.max(1, cheekCount),
  }
}

export function getBlinkStatusLabel(state: BlinkCaptureState): string {
  switch (state) {
    case 'initializing':
      return 'Starting camera…'
    case 'calibrating':
      return 'Scanning eyes · Hold steady'
    case 'waiting_blink':
      return 'Eyes aligned · Blink now to capture'
    case 'blink_detected':
      return 'Blink detected! Capturing live photo…'
    case 'motion_warning':
      return 'Hold steady, then blink naturally'
    case 'low_light':
      return 'Center face in brighter light'
    case 'captured':
      return 'Live photo captured'
  }
}

export function useBlinkCapture({
  active,
  videoRef,
  onCaptured,
  onError,
}: {
  active: boolean
  videoRef: RefObject<HTMLVideoElement | null>
  onCaptured: (frames: string[]) => void
  onError?: (message: string) => void
}) {
  const [blinkState, setBlinkState] = useState<BlinkCaptureState>('initializing')
  const [canManualFallback, setCanManualFallback] = useState(false)
  const [resetCounter, setResetCounter] = useState(0)

  const onCapturedRef = useRef(onCaptured)
  const onErrorRef = useRef(onError)
  useEffect(() => {
    onCapturedRef.current = onCaptured
    onErrorRef.current = onError
  }, [onCaptured, onError])

  const resetBlinkDetector = useCallback(() => {
    setCanManualFallback(false)
    setBlinkState('initializing')
    setResetCounter((c) => c + 1)
  }, [])

  const triggerManualCapture = useCallback(async () => {
    const video = videoRef.current
    if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      onErrorRef.current?.('Camera is not ready yet. Please wait a moment and try again.')
      return
    }
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      onErrorRef.current?.('Could not read camera frame. Please try again.')
      return
    }
    setBlinkState('blink_detected')
    const frames: string[] = []
    for (let i = 0; i < 6; i += 1) {
      const frame = grabJpegFrame(video, canvas, ctx, 0.82)
      if (frame) frames.push(frame)
      if (i < 5) {
        await new Promise((resolve) => window.setTimeout(resolve, 160))
      }
    }
    if (frames.length < 4) {
      setBlinkState('waiting_blink')
      onErrorRef.current?.('Could not capture enough live frames. Please try again.')
      return
    }
    setBlinkState('captured')
    onCapturedRef.current(frames)
  }, [videoRef])

  useEffect(() => {
    if (!active) {
      return
    }

    let cancelled = false
    let finishingBurst = false
    const analysisCanvas = document.createElement('canvas')
    analysisCanvas.width = ANALYSIS_W
    analysisCanvas.height = ANALYSIS_H
    const analysisCtx = analysisCanvas.getContext('2d', { willReadFrequently: true })

    const captureCanvas = document.createElement('canvas')
    const captureCtx = captureCanvas.getContext('2d')
    if (!analysisCtx || !captureCtx) {
      onErrorRef.current?.('Could not initialize camera analyzer.')
      return
    }

    const gray = new Uint8Array(ANALYSIS_W * ANALYSIS_H)
    const baseGray = new Float32Array(ANALYSIS_W * ANALYSIS_H)
    let prevGray: Uint8Array | null = null

    let internalPhase: 'calibrating' | 'waiting' | 'blinking' | 'done' = 'calibrating'
    let calibYChoices: number[] = []
    let calibContrasts: number[] = []
    let calibFrames = 0
    let baseEyeY = 40
    let baseContrast = 1
    let baseCheekMean = 120
    let blinkStartedAt = 0
    let waitingStartedAt = 0
    let tickCount = 0

    const preOpenRing: string[] = []
    let preSnapshot: string[] = []
    let blinkFrames: string[] = []

    const pushOpenRing = (video: HTMLVideoElement) => {
      const f = grabJpegFrame(video, captureCanvas, captureCtx, 0.82)
      if (!f) return
      preOpenRing.push(f)
      if (preOpenRing.length > 6) {
        preOpenRing.shift()
      }
    }

    const resetCalibration = () => {
      internalPhase = 'calibrating'
      calibYChoices = []
      calibContrasts = []
      calibFrames = 0
      blinkFrames = []
      setBlinkState('calibrating')
    }

    const completeBlinkBurst = async (video: HTMLVideoElement) => {
      finishingBurst = true
      internalPhase = 'done'
      try {
        // Wait briefly so eyelids finish reopening cleanly for crisp SFace recognition on final frame
        await new Promise((r) => window.setTimeout(r, 90))
        if (cancelled) return
        const open1 = grabJpegFrame(video, captureCanvas, captureCtx, 0.82)
        await new Promise((r) => window.setTimeout(r, 130))
        if (cancelled) return
        const open2 = grabJpegFrame(video, captureCanvas, captureCtx, 0.82)
        if (!open1 || !open2) {
          finishingBurst = false
          resetCalibration()
          return
        }

        const pre1 = preSnapshot[0] ?? open1
        const pre2 = preSnapshot[Math.min(1, preSnapshot.length - 1)] ?? pre1
        const blink1 = blinkFrames[0] ?? pre2
        const blink2 = blinkFrames[1] ?? blink1
        const burst = [pre1, pre2, blink1, blink2, open1, open2]

        setBlinkState('captured')
        onCapturedRef.current(burst)
      } catch {
        if (!cancelled) {
          finishingBurst = false
          resetCalibration()
        }
      }
    }

    const fallbackTimer = window.setTimeout(() => {
      if (!cancelled) {
        setCanManualFallback(true)
      }
    }, FALLBACK_DELAY_MS)

    const intervalId = window.setInterval(() => {
      if (cancelled || finishingBurst) return
      const video = videoRef.current
      if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
        return
      }

      tickCount += 1
      analysisCtx.drawImage(video, 0, 0, ANALYSIS_W, ANALYSIS_H)
      const imgData = analysisCtx.getImageData(0, 0, ANALYSIS_W, ANALYSIS_H).data
      for (let i = 0, p = 0; i < gray.length; i += 1, p += 4) {
        gray[i] = (imgData[p] * 77 + imgData[p + 1] * 150 + imgData[p + 2] * 29) >> 8
      }

      const faceStats = measureFaceStats(gray)
      if (faceStats.mean < 28 || faceStats.mean > 240 || faceStats.std < 9) {
        setBlinkState('low_light')
        prevGray = null
        if (internalPhase !== 'calibrating') resetCalibration()
        return
      }

      if (internalPhase === 'calibrating') {
        setBlinkState('calibrating')
        let steady = true
        if (prevGray) {
          let frameDiff = 0
          let c = 0
          for (let y = 30; y < 90; y += 3) {
            const row = y * ANALYSIS_W
            for (let x = 48; x < 112; x += 3) {
              frameDiff += Math.abs(gray[row + x] - prevGray[row + x])
              c += 1
            }
          }
          if (frameDiff / Math.max(1, c) > 6.5) {
            steady = false
          }
        }
        prevGray = new Uint8Array(gray)

        if (!steady) {
          calibYChoices = []
          calibContrasts = []
          calibFrames = 0
          setBlinkState('motion_warning')
          return
        }

        const bestBand = locateBestEyeBand(gray)
        calibYChoices.push(bestBand.y0)
        calibContrasts.push(bestBand.contrastScore)

        if (calibFrames === 0) {
          for (let i = 0; i < gray.length; i += 1) baseGray[i] = gray[i]
          baseCheekMean = bestBand.cheekMean
        } else {
          for (let i = 0; i < gray.length; i += 1) {
            baseGray[i] = baseGray[i] * 0.75 + gray[i] * 0.25
          }
          baseCheekMean = baseCheekMean * 0.75 + bestBand.cheekMean * 0.25
        }
        calibFrames += 1

        if (tickCount % 2 === 0) {
          pushOpenRing(video)
        }

        if (calibFrames >= 6) {
          const sortedY = [...calibYChoices].sort((a, b) => a - b)
          const sortedC = [...calibContrasts].sort((a, b) => a - b)
          baseEyeY = sortedY[Math.floor(sortedY.length / 2)]
          baseContrast = Math.max(0.05, sortedC[Math.floor(sortedC.length / 2)])
          internalPhase = 'waiting'
          waitingStartedAt = Date.now()
          setBlinkState('waiting_blink')
        }
        return
      }

      // Measure best eye metrics in a tiny ±2px window around calibrated baseEyeY
      let bestCurrent = eyeWindowMetrics(gray, baseEyeY)
      for (const offset of [-2, 2]) {
        const yTry = baseEyeY + offset
        if (yTry >= 24 && yTry <= 56) {
          const m = eyeWindowMetrics(gray, yTry)
          if (m.contrastScore > bestCurrent.contrastScore) {
            bestCurrent = m
          }
        }
      }

      const exposureShift = bestCurrent.cheekMean - baseCheekMean
      const { eyeDiff, cheekDiff } = compareRegions(gray, baseGray, baseEyeY, exposureShift)
      const contrastRatio = bestCurrent.contrastScore / baseContrast
      const selectiveEyeRatio = eyeDiff / Math.max(1.8, cheekDiff)

      if (internalPhase === 'waiting') {
        if (cheekDiff > 8.5) {
          setBlinkState('motion_warning')
          // Re-anchor smoothly if user shifted seat/camera instead of freezing forever
          if (Date.now() - waitingStartedAt > 1200) {
            resetCalibration()
          }
          return
        }

        setBlinkState('waiting_blink')
        if (tickCount % 2 === 0) {
          pushOpenRing(video)
        }

        const isBlinkDip =
          (contrastRatio <= 0.79 && eyeDiff >= 3.0) ||
          (eyeDiff >= 5.0 && selectiveEyeRatio >= 1.72 && cheekDiff <= 4.6)

        if (isBlinkDip) {
          internalPhase = 'blinking'
          blinkStartedAt = Date.now()
          preSnapshot = preOpenRing.slice(-2)
          const peakFrame = grabJpegFrame(video, captureCanvas, captureCtx, 0.82)
          blinkFrames = peakFrame ? [peakFrame] : []
          setBlinkState('blink_detected')
          return
        }

        // Gently adapt open-eye baseline to lighting drift when completely steady
        if (cheekDiff < 3.5 && eyeDiff < 3.2) {
          for (let i = 0; i < gray.length; i += 1) {
            baseGray[i] = baseGray[i] * 0.92 + (gray[i] - exposureShift * 0.5) * 0.08
          }
          baseContrast = baseContrast * 0.92 + bestCurrent.contrastScore * 0.08
          baseCheekMean = baseCheekMean * 0.92 + bestCurrent.cheekMean * 0.08
        }
        return
      }

      if (internalPhase === 'blinking') {
        const elapsed = Date.now() - blinkStartedAt
        if (blinkFrames.length < 2) {
          const midFrame = grabJpegFrame(video, captureCanvas, captureCtx, 0.82)
          if (midFrame) blinkFrames.push(midFrame)
        }

        if (elapsed > 950) {
          // Held closed too long or obscured camera -> reset
          resetCalibration()
          return
        }

        const hasReopened =
          elapsed >= 90 &&
          (contrastRatio >= 0.84 || (eyeDiff <= 4.0 && elapsed >= 140))

        if (hasReopened) {
          void completeBlinkBurst(video)
        }
      }
    }, TICK_MS)

    return () => {
      cancelled = true
      window.clearInterval(intervalId)
      window.clearTimeout(fallbackTimer)
    }
  }, [active, videoRef, resetCounter])

  const effectiveState: BlinkCaptureState = active ? blinkState : 'initializing'

  return {
    blinkState: effectiveState,
    statusText: getBlinkStatusLabel(effectiveState),
    canManualFallback: active && canManualFallback,
    triggerManualCapture,
    resetBlinkDetector,
  }
}
