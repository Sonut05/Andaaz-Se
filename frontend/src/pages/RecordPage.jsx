import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Circle,
  Loader2,
  RotateCcw,
  Square,
  Upload,
} from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Button from '../components/Button'
import ErrorStateCard from '../components/ErrorStateCard'
import { useVideoRecorder } from '../hooks/useVideoRecorder'
import {
  formatFileSize,
  formatTimestamp,
  validateVideoFile,
} from '../services/videoValidation'

export default function RecordPage() {
  const navigate = useNavigate()
  const {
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
  } = useVideoRecorder()

  const [validationError, setValidationError] = useState(null)

  const handleContinue = () => {
    if (!recordedFile) return
    const result = validateVideoFile(recordedFile)
    if (!result.valid) {
      setValidationError(result.message)
      return
    }
    setValidationError(null)
    navigate('/processing', {
      state: {
        source: 'recording',
        file: recordedFile,
      },
    })
  }

  const handleRetake = () => {
    setValidationError(null)
    retake()
  }

  if (status === 'error' && errorCode === 'permission_denied') {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-1 items-center px-4 py-12 sm:px-6">
        <ErrorStateCard
          type="permission_denied"
          message={errorMessage}
          onRetry={requestCamera}
        />
      </div>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-4 py-10 sm:px-6 sm:py-12">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Record Dadi&apos;s Kitchen
          </h1>
          <p className="mt-1.5 text-sm text-ink-muted sm:text-base">
            Capture the recipe directly in your browser. Nothing is uploaded
            automatically.
          </p>
        </div>

        <Button variant="ghost" size="sm" onClick={() => navigate('/')}>
          <ArrowLeft className="h-4 w-4" />
          Back Home
        </Button>
      </div>

      <section className="animate-fade-up overflow-hidden rounded-3xl border border-cream-border bg-parchment shadow-[var(--shadow-warm)]">
        {/* Video preview area */}
        <div className="relative aspect-video w-full overflow-hidden bg-[#2A1D14]">
          {(status === 'ready' || status === 'recording') && (
            <video
              ref={previewVideoRef}
              autoPlay
              muted
              playsInline
              className="h-full w-full object-cover"
            />
          )}

          {status === 'preview' && recordedUrl && (
            <video
              src={recordedUrl}
              controls
              playsInline
              className="h-full w-full object-contain"
            />
          )}

          {(status === 'idle' || status === 'requesting' || status === 'error') && (
            <div className="flex h-full w-full flex-col items-center justify-center px-6 text-center text-cream">
              {status === 'requesting' ? (
                <>
                  <Loader2 className="h-10 w-10 animate-spin text-saffron" />
                  <p className="mt-4 font-serif text-xl font-semibold">
                    Asking for camera &amp; microphone access...
                  </p>
                  <p className="mt-1 text-xs text-cream/75">
                    Please allow permissions in your browser prompt.
                  </p>
                </>
              ) : status === 'error' ? (
                <>
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-terracotta/25 text-[#f6b1a5]">
                    <Camera className="h-7 w-7" />
                  </div>
                  <p className="mt-4 font-serif text-xl font-semibold">
                    Camera unavailable
                  </p>
                  <p className="mt-2 max-w-md text-sm text-cream/80">
                    {errorMessage}
                  </p>
                </>
              ) : (
                <>
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-saffron/20 text-saffron">
                    <Camera className="h-7 w-7" />
                  </div>
                  <p className="mt-4 font-serif text-xl font-semibold">
                    Ready when you are
                  </p>
                  <p className="mt-1.5 max-w-sm text-sm text-cream/75">
                    Enable your camera and microphone to preview the frame
                    before recording starts.
                  </p>
                </>
              )}
            </div>
          )}

          {/* Live recording badge */}
          {status === 'recording' && (
            <div className="absolute left-4 top-4 inline-flex items-center gap-2 rounded-full bg-ink/80 px-3.5 py-1.5 text-xs font-semibold text-cream backdrop-blur-sm">
              <span className="animate-pulse-ring h-2.5 w-2.5 rounded-full bg-terracotta" />
              REC · {formatTimestamp(elapsedSeconds)}
            </div>
          )}

          {status === 'preview' && recordedFile && (
            <div className="absolute left-4 top-4 inline-flex items-center gap-2 rounded-full bg-cardamom/90 px-3.5 py-1.5 text-xs font-semibold text-cream backdrop-blur-sm">
              Preview · {formatFileSize(recordedFile.size)}
            </div>
          )}
        </div>

        {/* Controls bar */}
        <div className="flex flex-col items-stretch justify-between gap-3 border-t border-cream-border bg-parchment p-5 sm:flex-row sm:items-center sm:p-6">
          <div className="text-xs text-ink-subtle sm:text-sm">
            {status === 'idle' &&
              'Audio and video stay locally in your browser until you continue.'}
            {status === 'requesting' && 'Waiting for browser permission...'}
            {status === 'ready' &&
              'Camera preview is live. Tap Start Recording whenever dadi begins.'}
            {status === 'recording' &&
              'Recording in progress. Keep audio close to the stove.'}
            {status === 'preview' &&
              'Review your clip below. Retake if needed, or continue.'}
            {status === 'error' &&
              'You can retry camera access or upload an existing video.'}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {status === 'idle' && (
              <Button variant="primary" size="md" onClick={requestCamera}>
                <Camera className="h-4 w-4" />
                Enable Camera
              </Button>
            )}

            {status === 'ready' && (
              <Button variant="danger" size="md" onClick={startRecording}>
                <Circle className="h-4 w-4 fill-current" />
                Start Recording
              </Button>
            )}

            {status === 'recording' && (
              <Button variant="danger" size="md" onClick={stopRecording}>
                <Square className="h-4 w-4 fill-current" />
                Stop Recording
              </Button>
            )}

            {status === 'preview' && (
              <>
                <Button variant="secondary" size="md" onClick={handleRetake}>
                  <RotateCcw className="h-4 w-4" />
                  Retake
                </Button>
                <Button variant="primary" size="md" onClick={handleContinue}>
                  Continue
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </>
            )}

            {status === 'error' && (
              <>
                <Button variant="primary" size="md" onClick={requestCamera}>
                  <RotateCcw className="h-4 w-4" />
                  Retry
                </Button>
                <Button
                  variant="outline"
                  size="md"
                  onClick={() => navigate('/')}
                >
                  <Upload className="h-4 w-4" />
                  Upload Video
                </Button>
              </>
            )}
          </div>
        </div>
      </section>

      {validationError && (
        <div
          role="alert"
          className="animate-fade-up mt-4 flex items-start gap-2.5 rounded-2xl border border-terracotta/25 bg-terracotta-soft px-4 py-3 text-sm text-terracotta"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{validationError}</span>
        </div>
      )}
    </div>
  )
}
