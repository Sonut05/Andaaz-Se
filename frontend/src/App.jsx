import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import MainLayout from './layouts/MainLayout'
import AuthPage from './pages/AuthPage'
import CookbookPage from './pages/CookbookPage'
import ErrorPage from './pages/ErrorPage'
import HomePage from './pages/HomePage'
import ProcessingPage from './pages/ProcessingPage'
import RecipePage from './pages/RecipePage'
import RecordPage from './pages/RecordPage'

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<MainLayout />}>
            <Route index element={<HomePage />} />
            <Route path="record" element={<RecordPage />} />
            <Route path="processing" element={<ProcessingPage />} />
            <Route path="cookbook" element={<CookbookPage />} />
            <Route path="login" element={<AuthPage />} />
            <Route path="recipe" element={<RecipePage />} />
            <Route path="recipe/:shareId" element={<RecipePage />} />
            <Route path="error" element={<ErrorPage />} />
            <Route path="*" element={<ErrorPage defaultType="not_found" />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
