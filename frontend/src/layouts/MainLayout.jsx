import { LogIn, LogOut } from 'lucide-react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import BrandMark from '../components/BrandMark'
import { useAuth } from '../context/AuthContext'

const NAV_ITEMS = [
  { to: '/', label: 'Home', mobileHidden: false },
  { to: '/record', label: 'Record', mobileHidden: true },
  { to: '/cookbook', label: 'Cookbook', mobileHidden: false },
]

export default function MainLayout() {
  const { user, isAuthenticated, logout } = useAuth()

  return (
    <div className="flex min-h-screen flex-col bg-cream text-ink">
      <header className="print:hidden sticky top-0 z-30 border-b border-cream-border/80 bg-cream/90 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-4 py-3.5 sm:gap-4 sm:px-6">
          <BrandMark />

          <nav aria-label="Primary" className="flex shrink-0 items-center gap-1 sm:gap-2">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `${item.mobileHidden ? 'hidden sm:inline-flex' : 'inline-flex'} shrink-0 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs font-medium transition-colors sm:px-3.5 sm:text-sm ${
                    isActive
                      ? 'bg-saffron-soft text-saffron-dark'
                      : 'text-ink-muted hover:bg-sand/70 hover:text-ink'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}

            {isAuthenticated ? (
              <button
                type="button"
                onClick={logout}
                aria-label="Sign out"
                title={`Signed in as ${user?.email || user?.name}`}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-cream-border bg-parchment px-2.5 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-sand sm:px-3.5 sm:text-sm"
              >
                <span className="hidden max-w-[100px] truncate md:inline">
                  {user?.name?.split(' ')[0]}
                </span>
                <LogOut className="h-3.5 w-3.5 text-ink-muted" />
              </button>
            ) : (
              <Link
                to="/login"
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-saffron px-3 py-1.5 text-xs font-semibold text-parchment shadow-sm transition-colors hover:bg-saffron-dark sm:px-3.5 sm:text-sm"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main className="hero-glow flex flex-1 flex-col">
        <Outlet />
      </main>

      <footer className="print:hidden border-t border-cream-border/80 bg-cream/80">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-center text-xs text-ink-subtle sm:flex-row sm:px-6 sm:text-left">
          <p className="font-serif text-sm text-ink-muted">
            Andaaz Se — preserving intuitive home cooking, one story at a time.
          </p>
          <p>Supports MP4, MOV &amp; WEBM · Max 100 MB</p>
        </div>
      </footer>
    </div>
  )
}
