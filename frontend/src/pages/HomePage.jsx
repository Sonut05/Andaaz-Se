import { BookOpen, Loader2, Sparkles, Upload, Video } from 'lucide-react'
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Button from '../components/Button'
import UploadDropzone from '../components/UploadDropzone'
import { useDemoLoader } from '../hooks/useDemoLoader'

const HOW_IT_WORKS = [
  {
    step: '01',
    title: 'Share the moment',
    description:
      'Upload a clip or record dadi cooking right from your kitchen table.',
    icon: Video,
  },
  {
    step: '02',
    title: 'We catch her andaaz',
    description:
      'Spoken Hindi/Hinglish cues, hand gestures, and visual signs are gently interpreted.',
    icon: Sparkles,
  },
  {
    step: '03',
    title: 'Keep it forever',
    description:
      'Receive structured ingredients, step timestamps, visual cues, and dadi’s tips.',
    icon: BookOpen,
  },
]

export default function HomePage() {
  const navigate = useNavigate()
  const fileInputRef = useRef(null)
  const [selectedFile, setSelectedFile] = useState(null)
  const { isLoadingDemo, loadDemo } = useDemoLoader()

  const handleContinue = () => {
    if (!selectedFile) return
    navigate('/processing', {
      state: {
        source: 'upload',
        file: selectedFile,
      },
    })
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
      {/* Hero section */}
      <section className="animate-fade-up mx-auto max-w-3xl text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-saffron/30 bg-saffron-soft px-3.5 py-1 text-xs font-semibold tracking-wide text-saffron-dark">
          <Sparkles className="h-3.5 w-3.5" />
          Andaaz Se
        </span>

        <h1 className="mt-5 font-serif text-4xl font-bold leading-[1.12] tracking-tight text-ink sm:text-5xl md:text-6xl">
          Dadi&apos;s cooking, in recipe form.
        </h1>

        <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-ink-muted sm:text-lg">
          Turn your grandmother&apos;s cooking videos into clear, structured
          recipes — preserving every &ldquo;thoda sa,&rdquo; &ldquo;ek
          mutthi,&rdquo; and visual cue she cooks by heart.
        </p>

        {/* Primary CTA group */}
        <div className="mt-7 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <Button
            size="lg"
            variant="primary"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-4 w-4" />
            Upload a Video
          </Button>

          <Button
            size="lg"
            variant="secondary"
            onClick={() => navigate('/record')}
          >
            <Video className="h-4 w-4" />
            Record Now
          </Button>

          <Button
            size="lg"
            variant="outline"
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

      {/* Upload Dropzone */}
      <section className="animate-fade-up mx-auto mt-10 w-full max-w-2xl">
        <UploadDropzone
          inputRef={fileInputRef}
          selectedFile={selectedFile}
          onFileSelect={setSelectedFile}
          onClear={() => setSelectedFile(null)}
          onContinue={handleContinue}
        />
      </section>

      {/* Compact How It Works */}
      <section className="mt-16 sm:mt-20">
        <div className="mb-7 text-center">
          <h2 className="font-serif text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            From kitchen instinct to keepsake
          </h2>
          <p className="mt-1.5 text-sm text-ink-subtle">
            Three gentle steps to capture the recipes that were never written down.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-3 sm:gap-5">
          {HOW_IT_WORKS.map(({ step, title, description, icon: Icon }) => (
            <div
              key={step}
              className="rounded-3xl border border-cream-border bg-parchment p-6 shadow-[var(--shadow-warm-sm)] transition-transform duration-200 hover:-translate-y-0.5"
            >
              <div className="flex items-center justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-saffron-soft text-saffron-dark">
                  <Icon className="h-5 w-5" strokeWidth={1.8} />
                </div>
                <span className="font-serif text-lg font-semibold text-cream-border">
                  {step}
                </span>
              </div>
              <h3 className="mt-4 font-serif text-lg font-semibold text-ink">
                {title}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                {description}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
