import { useCallback, useEffect, useRef, useState } from 'react'

function getSupportedRecorderMimeType() {
  if (typeof MediaRecorder === 'undefined') return ''
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ]
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || ''
}

/**
 * Manages browser camera/microphone permissions and MediaRecorder lifecycle.
 * Never uploads anything automatically.
 */
export function useVideoRecorder() {
  const [status, setStatus] = useState('idle') // idle | requesting | ready | recording | preview | error
  const [errorCode, setErrorCode] = useState(null)
  const [errorMessage, setErrorMessage] = useState('')
  const [recordedUrl, setRecordedUrl] = useState(null)
  const [recordedFile, setRecordedFile] = useState(null)
  const [elapsedSeconds, setElapsedSeconds] = useState(0)

  const streamRef = useRef(null)
  const recorderRef = useRef(null)
  const chunksRef = useRef([])
  const previewVideoRef = useRef(null)
  const timerRef = useRef(null)
  const recordedUrlRef = useRef(null)

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const stopStreamTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = null
    }
  }, [])

  const revokeRecordedUrl = useCallback(() => {
    if (recordedUrlRef.current) {
      URL.revokeObjectURL(recordedUrlRef.current)
      recordedUrlRef.current = null
    }
    setRecordedUrl(null)
    setRecordedFile(null)
  }, [])

  const attachStreamToVideo = useCallback(() => {
    if (previewVideoRef.current && streamRef.current) {
      previewVideoRef.current.srcObject = streamRef.current
    }
  }, [])

  const requestCamera = useCallback(async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setStatus('error')
      setErrorCode('unsupported_browser')
      setErrorMessage(
        'Your browser does not support in-browser video recording. Please upload an MP4, MOV, or WEBM file instead.',
      )
      return
    }

    clearTimer()
    revokeRecordedUrl()
    stopStreamTracks()
    setErrorCode(null)
    setErrorMessage('')
    setElapsedSeconds(0)
    setStatus('requesting')

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: true,
      })
      streamRef.current = stream
      setStatus('ready')
    } catch (err) {
      const name = err?.name || ''
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setErrorCode('permission_denied')
        setErrorMessage(
          'Camera or microphone permission was denied. Please enable access in your browser settings and try again.',
        )
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setErrorCode('device_not_found')
        setErrorMessage(
          'No camera or microphone was detected on this device. You can upload an existing video instead.',
        )
      } else {
        setErrorCode('recorder_error')
        setErrorMessage(
          'Unable to access your camera and microphone right now. Please check device permissions and retry.',
        )
      }
      setStatus('error')
    }
  }, [clearTimer, revokeRecordedUrl, stopStreamTracks])

  useEffect(() => {
    if (status === 'ready' || status === 'recording') {
      attachStreamToVideo()
    }
  }, [status, attachStreamToVideo])

  const startRecording = useCallback(() => {
    if (!streamRef.current) return
    chunksRef.current = []
    setElapsedSeconds(0)

    try {
      const mimeType = getSupportedRecorderMimeType()
      const recorder = mimeType
        ? new MediaRecorder(streamRef.current, { mimeType })
        : new MediaRecorder(streamRef.current)

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data)
        }
      }

      recorder.onstop = () => {
        clearTimer()
        const actualType = recorder.mimeType || mimeType || 'video/webm'
        const baseMime = actualType.split(';')[0]
        const ext = baseMime === 'video/mp4' ? '.mp4' : '.webm'
        const blob = new Blob(chunksRef.current, { type: baseMime })
        const url = URL.createObjectURL(blob)
        const file = new File([blob], `dadi-recording-${Date.now()}${ext}`, {
          type: baseMime,
        })

        recordedUrlRef.current = url
        setRecordedUrl(url)
        setRecordedFile(file)
        stopStreamTracks()
        setStatus('preview')
      }

      recorder.onerror = () => {
        clearTimer()
        stopStreamTracks()
        setErrorCode('recorder_error')
        setErrorMessage(
          'Recording encountered an unexpected error. Please retry.',
        )
        setStatus('error')
      }

      recorderRef.current = recorder
      recorder.start(250)
      setStatus('recording')
      timerRef.current = window.setInterval(() => {
        setElapsedSeconds((prev) => prev + 1)
      }, 1000)
    } catch {
      setErrorCode('recorder_error')
      setErrorMessage(
        'Could not start recording with this browser configuration. Try uploading a video instead.',
      )
      setStatus('error')
    }
  }, [clearTimer, stopStreamTracks])

  const stopRecording = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop()
    }
  }, [])

  const retake = useCallback(() => {
    requestCamera()
  }, [requestCamera])

  useEffect(() => {
    return () => {
      clearTimer()
      if (recorderRef.current && recorderRef.current.state === 'recording') {
        recorderRef.current.onstop = null
        recorderRef.current.stop()
      }
      stopStreamTracks()
      if (recordedUrlRef.current) {
        URL.revokeObjectURL(recordedUrlRef.current)
      }
    }
  }, [clearTimer, stopStreamTracks])

  return {
    status,
    errorCode,
    errorMessage,
    recordedUrl,
    recordedFile,
    elapsedSeconds,
    previewVideoRef,
    requestCamera,
    startRecording,
    stopRecording,
    retake,
  }
}
