import { AlertCircle, Flame, Loader2, LogIn, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import Button from '../components/Button'
import { useAuth } from '../context/AuthContext'

export default function AuthPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { login, register } = useAuth()

  const initialMode = location.state?.mode === 'register' ? 'register' : 'login'
  const redirectTo = location.state?.from || '/cookbook'

  const [mode, setMode] = useState(initialMode)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')

    if (mode === 'register' && !name.trim()) {
      setError('Please enter your name.')
      return
    }
    if (!email.trim()) {
      setError('Please enter your email address.')
      return
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters long.')
      return
    }

    setSubmitting(true)
    try {
      if (mode === 'register') {
        await register({ name: name.trim(), email: email.trim(), password })
      } else {
        await login({ email: email.trim(), password })
      }
      navigate(redirectTo, { replace: true })
    } catch (err) {
      setError(err?.message || 'Authentication failed. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 items-center px-4 py-12 sm:px-6">
      <section className="animate-fade-up w-full rounded-3xl border border-cream-border bg-parchment p-7 shadow-[var(--shadow-warm)] sm:p-9">
        <div className="mb-5 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-saffron-soft text-saffron-dark">
            <Flame className="h-6 w-6" />
          </div>
          <h1 className="font-serif text-3xl font-bold text-ink">
            {mode === 'register' ? 'Start your cookbook' : 'Welcome back'}
          </h1>
          <p className="mt-1.5 text-sm text-ink-muted">
            {mode === 'register'
              ? 'Save and share your family recipes across sessions.'
              : 'Sign in to access your saved recipes and history.'}
          </p>
        </div>

        {/* Mode switch */}
        <div className="mb-6 grid grid-cols-2 rounded-full border border-cream-border bg-cream p-1">
          <button
            type="button"
            onClick={() => {
              setMode('login')
              setError('')
            }}
            className={`cursor-pointer rounded-full py-2 text-xs font-semibold transition-colors sm:text-sm ${
              mode === 'login'
                ? 'bg-saffron text-parchment shadow-sm'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register')
              setError('')
            }}
            className={`cursor-pointer rounded-full py-2 text-xs font-semibold transition-colors sm:text-sm ${
              mode === 'register'
                ? 'bg-saffron text-parchment shadow-sm'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label
                htmlFor="auth-name"
                className="mb-1.5 block text-xs font-semibold text-ink"
              >
                Your name
              </label>
              <input
                id="auth-name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Priya Sharma"
                className="w-full rounded-2xl border border-cream-border bg-cream px-4 py-2.5 text-sm text-ink placeholder:text-ink-subtle focus:border-saffron focus:outline-none focus:ring-2 focus:ring-saffron/30"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="mb-1.5 block text-xs font-semibold text-ink"
            >
              Email address
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-2xl border border-cream-border bg-cream px-4 py-2.5 text-sm text-ink placeholder:text-ink-subtle focus:border-saffron focus:outline-none focus:ring-2 focus:ring-saffron/30"
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="mb-1.5 block text-xs font-semibold text-ink"
            >
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              className="w-full rounded-2xl border border-cream-border bg-cream px-4 py-2.5 text-sm text-ink placeholder:text-ink-subtle focus:border-saffron focus:outline-none focus:ring-2 focus:ring-saffron/30"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-2xl border border-terracotta/25 bg-terracotta-soft px-3.5 py-2.5 text-xs text-terracotta sm:text-sm"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={submitting}
            className="w-full"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : mode === 'register' ? (
              <UserPlus className="h-4 w-4" />
            ) : (
              <LogIn className="h-4 w-4" />
            )}
            {submitting
              ? 'Please wait...'
              : mode === 'register'
                ? 'Create Account'
                : 'Sign In'}
          </Button>
        </form>
      </section>
    </div>
  )
}
