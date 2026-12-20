import {
  AlertCircle,
  BookOpen,
  CameraOff,
  Clock,
  FileWarning,
  FileX2,
  HardDrive,
  Home,
  Hourglass,
  KeyRound,
  Loader2,
  RotateCcw,
  ServerOff,
  Settings2,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useDemoLoader } from '../hooks/useDemoLoader'
import { getErrorConfig } from '../services/errorMessages'
import Button from './Button'

const ERROR_ICONS = {
  unsupported_format: FileWarning,
  file_too_large: HardDrive,
  empty_upload: AlertCircle,
  permission_denied: CameraOff,
  auth_error: KeyRound,
  config_error: Settings2,
  rate_limit: Hourglass,
  timeout: Clock,
  invalid_response: FileX2,
  demo_unavailable: BookOpen,
  processing_failed: AlertCircle,
  backend_unavailable: ServerOff,
  not_found: BookOpen,
}

export default function ErrorStateCard({
  type = 'processing_failed',
  title,
  message,
  onRetry,
  retryTo,
  showDemoAction = true,
}) {
  const navigate = useNavigate()
  const { isLoadingDemo, loadDemo } = useDemoLoader()
  const config = getErrorConfig(type)
  const Icon = ERROR_ICONS[type] || AlertCircle

  const handleRetry = () => {
    if (onRetry) {
      onRetry()
      return
    }
    navigate(retryTo || config.retryTo || '/')
  }

  const canShowDemo =
    showDemoAction && type !== 'not_found' && type !== 'demo_unavailable'

  return (
    <section
      className="animate-fade-up mx-auto w-full max-w-xl rounded-3xl border border-cream-border bg-parchment p-7 text-center shadow-[var(--shadow-warm)] sm:p-10"
      role="alert"
    >
      <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-terracotta-soft text-terracotta">
        <Icon className="h-7 w-7" strokeWidth={1.8} />
      </div>

      <h1 className="font-serif text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
        {title || config.title}
      </h1>

      <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-ink-muted sm:text-base">
        {message || config.message}
      </p>

      {config.tip && (
        <div className="mt-5 rounded-2xl border border-cream-border bg-cream/90 px-4 py-3 text-left text-xs leading-relaxed text-ink-muted sm:text-sm">
          <span className="font-semibold text-ink">Kitchen tip: </span>
          {config.tip}
        </div>
      )}

      <div className="mt-7 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <Button onClick={handleRetry} variant="primary" size="md">
          <RotateCcw className="h-4 w-4" />
          {config.primaryActionLabel}
        </Button>

        <Button onClick={() => navigate('/')} variant="secondary" size="md">
          <Home className="h-4 w-4" />
          Home
        </Button>

        {canShowDemo && (
          <Button
            onClick={loadDemo}
            disabled={isLoadingDemo}
            variant="outline"
            size="md"
          >
            {isLoadingDemo ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <BookOpen className="h-4 w-4" />
            )}
            {isLoadingDemo ? 'Loading Demo...' : 'Try Demo Recipe'}
          </Button>
        )}
      </div>
    </section>
  )
}
