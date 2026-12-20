import {
  AlertCircle,
  ArrowRight,
  Film,
  UploadCloud,
  X,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ACCEPT_ATTRIBUTE,
  formatFileSize,
  validateVideoFile,
} from '../services/videoValidation'
import Button from './Button'

export default function UploadDropzone({
  selectedFile,
  onFileSelect,
  onClear,
  onContinue,
  inputRef: externalInputRef,
}) {
  const internalRef = useRef(null)
  const fileInputRef = externalInputRef || internalRef
  const [isDragging, setIsDragging] = useState(false)
  const [validationError, setValidationError] = useState(null)

  const handleFile = (file) => {
    const result = validateVideoFile(file)
    if (!result.valid) {
      setValidationError(result)
      onClear?.()
      return
    }
    setValidationError(null)
    onFileSelect?.(file)
  }

  const handleInputChange = (event) => {
    const file = event.target.files?.[0]
    if (file) {
      handleFile(file)
    }
    event.target.value = ''
  }

  const handleDrop = (event) => {
    event.preventDefault()
    setIsDragging(false)
    const file = event.dataTransfer.files?.[0]
    if (file) {
      handleFile(file)
    }
  }

  const handleDragOver = (event) => {
    event.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = (event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setIsDragging(false)
    }
  }

  const handleClear = () => {
    setValidationError(null)
    onClear?.()
  }

  return (
    <div className="w-full">
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPT_ATTRIBUTE}
        onChange={handleInputChange}
        className="sr-only"
        aria-label="Choose cooking video file"
      />

      {!selectedFile ? (
        <div
          role="button"
          tabIndex={0}
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              fileInputRef.current?.click()
            }
          }}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          aria-label="Upload cooking video via drag and drop or file selection"
          className={`group flex cursor-pointer flex-col items-center justify-center rounded-3xl border-2 border-dashed px-6 py-10 text-center transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-saffron/60 sm:px-10 sm:py-12 ${
            isDragging
              ? 'scale-[1.01] border-saffron bg-saffron-soft/70'
              : 'border-cream-border bg-parchment/90 hover:border-saffron/70 hover:bg-parchment'
          }`}
        >
          <div
            className={`mb-4 flex h-14 w-14 items-center justify-center rounded-2xl transition-colors duration-200 ${
              isDragging
                ? 'bg-saffron text-parchment'
                : 'bg-saffron-soft text-saffron-dark group-hover:bg-saffron group-hover:text-parchment'
            }`}
          >
            <UploadCloud className="h-7 w-7" strokeWidth={1.75} />
          </div>

          <p className="font-serif text-xl font-semibold text-ink sm:text-2xl">
            {isDragging
              ? "Drop dadi's video right here"
              : 'Drop a cooking video here'}
          </p>
          <p className="mt-1.5 text-sm text-ink-muted">
            or{' '}
            <span className="font-semibold text-saffron-dark underline decoration-saffron/50 underline-offset-4">
              browse from your device
            </span>
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs text-ink-subtle">
            <span className="rounded-full border border-cream-border bg-cream px-3 py-1 font-medium">
              MP4, MOV, WEBM
            </span>
            <span className="rounded-full border border-cream-border bg-cream px-3 py-1 font-medium">
              Max 100 MB
            </span>
          </div>
        </div>
      ) : (
        <div className="animate-fade-up rounded-3xl border border-cream-border bg-parchment p-5 shadow-[var(--shadow-warm-sm)] sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-cardamom-soft text-cardamom">
                <Film className="h-6 w-6" strokeWidth={1.8} />
              </div>
              <div className="min-w-0 text-left">
                <p className="truncate text-sm font-semibold text-ink sm:text-base">
                  {selectedFile.name}
                </p>
                <p className="text-xs text-ink-subtle">
                  {formatFileSize(selectedFile.size)} · Ready to continue
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={handleClear}
                aria-label="Remove selected video"
              >
                <X className="h-4 w-4" />
                Remove
              </Button>
              <Button variant="primary" size="md" onClick={onContinue}>
                Continue
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {validationError && (
        <div
          role="alert"
          className="animate-fade-up mt-3 flex flex-col gap-2 rounded-2xl border border-terracotta/25 bg-terracotta-soft px-4 py-3 text-left text-sm text-terracotta sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{validationError.message}</span>
          </div>
          <Link
            to={`/error?type=${encodeURIComponent(validationError.errorType)}`}
            state={{
              type: validationError.errorType,
              message: validationError.message,
              retryTo: '/',
            }}
            className="shrink-0 text-xs font-semibold underline underline-offset-2 hover:text-ink"
          >
            Need help?
          </Link>
        </div>
      )}
    </div>
  )
}
