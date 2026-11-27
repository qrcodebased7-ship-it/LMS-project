import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { onAuthStateChanged, signOut } from 'firebase/auth'
import { auth } from './services/firebase'
import { getLibraryProfile } from './services/authService'
import Login from './pages/Login'
import StudentDashboard from './pages/StudentDashboard'
import FacultyDashboard from './pages/FacultyDashboard'
import AdminDashboard from './pages/AdminDashboard'
import './styles/Library.css'
import AuthContext from './contexts/AuthContext'

const roleHome = {
  student: '/student/dashboard',
  faculty: '/faculty/dashboard',
  admin: '/admin/dashboard',
}

function GuardedRoute({ role, children }) {
  const { user, loading } = useContext(AuthContext)
  const location = useLocation()
  if (loading) return <div className="app-loading"><span className="page-spinner" />Opening the reading room…</div>
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (user.role !== role) return <Navigate to={roleHome[user.role] || '/login'} replace state={{ notice: 'That page is reserved for another library role.' }} />
  return children
}

function AppRoutes() {
  const { user, loading } = useContext(AuthContext)
  const location = useLocation()
  const [noticeDismissed, setNoticeDismissed] = useState(false)
  const notice = noticeDismissed ? '' : location.state?.notice || ''

  if (loading) return <div className="app-loading"><span className="page-spinner" />Opening the reading room…</div>

  return (
    <>
      {notice && <div className="toast toast-info" role="status">{notice}<button aria-label="Dismiss notification" onClick={() => setNoticeDismissed(true)}>×</button></div>}
      <Routes>
        <Route path="/" element={<Navigate to={user ? roleHome[user.role] || '/login' : '/login'} replace />} />
        <Route path="/login" element={user ? <Navigate to={roleHome[user.role] || '/login'} replace /> : <Login />} />
        <Route path="/student/*" element={<GuardedRoute role="student"><StudentDashboard /></GuardedRoute>} />
        <Route path="/faculty/*" element={<GuardedRoute role="faculty"><FacultyDashboard /></GuardedRoute>} />
        <Route path="/admin/*" element={<GuardedRoute role="admin"><AdminDashboard /></GuardedRoute>} />
        <Route path="*" element={<Navigate to={user ? roleHome[user.role] || '/login' : '/login'} replace />} />
      </Routes>
    </>
  )
}

export default function App() {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const updateUser = useCallback((updates) => {
    setUser((currentUser) => currentUser ? { ...currentUser, ...updates } : currentUser)
  }, [])
  const value = useMemo(() => ({ user, loading, updateUser }), [user, loading, updateUser])
  useEffect(() => onAuthStateChanged(auth, async (firebaseUser) => {
    if (!firebaseUser) {
      setUser(null)
      setLoading(false)
      return
    }
    try {
      const profile = await getLibraryProfile(firebaseUser)
      setUser(profile)
    } catch (error) {
      console.error('Unable to load the library profile from Firestore.', error)
      setUser(null)
      await signOut(auth)
    } finally {
      setLoading(false)
    }
  }), [])

  return (
    <AuthContext.Provider value={value}>
      <BrowserRouter><AppRoutes /></BrowserRouter>
    </AuthContext.Provider>
  )
}
