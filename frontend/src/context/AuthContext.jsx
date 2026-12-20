import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import {
  clearStoredToken,
  fetchCurrentUser,
  getStoredToken,
  loginUser,
  registerUser,
  setStoredToken,
} from '../services/api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const initialToken = getStoredToken()
  const [token, setToken] = useState(initialToken)
  const [user, setUser] = useState(null)
  const [isLoading, setIsLoading] = useState(Boolean(initialToken))

  useEffect(() => {
    if (!token) return undefined

    const controller = new AbortController()
    let active = true

    fetchCurrentUser(token, controller.signal)
      .then((profile) => {
        if (!active) return
        setUser(profile)
        setIsLoading(false)
      })
      .catch((err) => {
        if (!active || err?.name === 'AbortError') return
        clearStoredToken()
        setToken(null)
        setUser(null)
        setIsLoading(false)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [token])

  const login = useCallback(async ({ email, password }) => {
    const authData = await loginUser({ email, password })
    setStoredToken(authData.access_token)
    setToken(authData.access_token)
    setUser(authData.user)
    setIsLoading(false)
    return authData.user
  }, [])

  const register = useCallback(async ({ name, email, password }) => {
    const authData = await registerUser({ name, email, password })
    setStoredToken(authData.access_token)
    setToken(authData.access_token)
    setUser(authData.user)
    setIsLoading(false)
    return authData.user
  }, [])

  const logout = useCallback(() => {
    clearStoredToken()
    setToken(null)
    setUser(null)
    setIsLoading(false)
  }, [])

  const value = useMemo(
    () => ({
      user,
      token,
      isAuthenticated: Boolean(user && token),
      isLoading,
      login,
      register,
      logout,
    }),
    [user, token, isLoading, login, register, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return ctx
}
