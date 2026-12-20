import { ArrowLeft, BookOpen, Film, Info, Loader2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import Button from '../components/Button'
import ErrorStateCard from '../components/ErrorStateCard'
import ProcessingLoader from '../components/ProcessingLoader'
import { useDemoLoader } from '../hooks/useDemoLoader'
import { uploadVideoForRecipe } from '../services/api'
import { formatFileSize } from '../services/videoValidation'

export default function ProcessingPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { isLoadingDemo, loadDemo } = useDemoLoader()

  const file = location.state?.file || null
  const [attempt, setAttempt] = useState(0)
  const [errorState, setErrorState] = useState(null)

  const abortControllerRef = useRef(null)
  const startedKeyRef = useRef(null)
  const isMountedRef = useRef(true)

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  useEffect(() => {
    if (!file) return

    const requestKey = `${file.name}-${file.size}-${file.lastModified}-${attempt}`
    if (startedKeyRef.current === requestKey) {
      return
    }
    startedKeyRef.current = requestKey

    const controller = new AbortController()
    abortControllerRef.current = controller

    uploadVideoForRecipe(file, controller.signal)
      .then((result) => {
        if (!isMountedRef.current) return
        const targetPath = result.shareId ? `/recipe/${result.shareId}` : '/recipe'
        navigate(targetPath, {
          replace: true,
          state: {
            recipe: result.recipe,
            isDemo: false,
            source: result.source,
            cacheHit: result.cacheHit,
            shareId: result.shareId,
            videoFile: file,
          },
        })
      })
      .catch((err) => {
        if (!isMountedRef.current || err?.name === 'AbortError') return
        setErrorState({
          type: err?.errorType || 'processing_failed',
          message:
            err?.message ||
            'Something went wrong while processing your video. Please try again.',
        })
      })
  }, [file, attempt, navigate])

  const handleCancel = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
    navigate('/')
  }

  const handleRetry = () => {
    setErrorState(null)
    setAttempt((prev) => prev + 1)
  }

  // No file passed (e.g., direct visit or browser refresh)
  if (!file) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-4 py-14 sm:px-6">
        <section className="animate-fade-up w-full rounded-3xl border border-cream-border bg-parchment px-6 py-12 text-center shadow-[var(--shadow-warm)] sm:px-10">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-saffron-soft text-saffron-dark">
            <Film className="h-7 w-7" />
          </div>
          <h1 className="font-serif text-2xl font-semibold text-ink sm:text-3xl">
            No video selected yet
          </h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-ink-muted sm:text-base">
            Upload or record a cooking video first so Andaaz Se can send it to
            the backend for recipe extraction.
          </p>
          <div className="mt-7 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
            <Button variant="primary" size="md" onClick={() => navigate('/')}>
              <ArrowLeft className="h-4 w-4" />
              Upload a Video
            </Button>
            <Button
              variant="outline"
              size="md"
              disabled={isLoadingDemo}
              onClick={loadDemo}
            >
              {isLoadingDemo ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <BookOpen className="h-4 w-4" />
              )}
              {isLoadingDemo ? 'Loading Demo...' : 'Try Demo Recipe'}
            </Button>
          </div>
        </section>
      </div>
    )
  }

  // Actual processing failed — never silently fall back to demo data
  if (errorState) {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-1 items-center justify-center px-4 py-12 sm:px-6">
        <ErrorStateCard
          type={errorState.type}
          message={errorState.message}
          onRetry={handleRetry}
          showDemoAction
        />
      </div>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-4 py-14 sm:px-6">
      <section className="animate-fade-up w-full rounded-3xl border border-cream-border bg-parchment px-6 py-12 text-center shadow-[var(--shadow-warm)] sm:px-12 sm:py-14">
        <ProcessingLoader />

        <div className="mx-auto mt-8 inline-flex max-w-full items-center gap-2.5 rounded-full border border-cream-border bg-cream px-4 py-2 text-xs text-ink-muted">
          <Film className="h-4 w-4 shrink-0 text-saffron" />
          <span className="truncate font-semibold text-ink">{file.name}</span>
          {typeof file.size === 'number' && (
            <span className="shrink-0 text-ink-subtle">
              ({formatFileSize(file.size)})
            </span>
          )}
        </div>

        <div className="mx-auto mt-7 flex max-w-lg items-start gap-2.5 rounded-2xl border border-cream-border bg-cream/80 px-4 py-3 text-left text-xs leading-relaxed text-ink-muted sm:text-sm">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
          <p>
            Your video is actively being uploaded and analyzed by the backend.
            Depending on length, this can take 15–90 seconds. Keep this tab open
            — these messages are waiting prompts, not individual server stages.
          </p>
        </div>

        <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
          <Button variant="secondary" size="md" onClick={handleCancel}>
            <ArrowLeft className="h-4 w-4" />
            Cancel &amp; Go Home
          </Button>
        </div>
      </section>
    </div>
  )
}
