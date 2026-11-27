import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { loginWithEmail, requestPasswordReset } from '../services/authService'
import '../styles/Login.css'

const homes = { student: '/student/dashboard', faculty: '/faculty/dashboard', admin: '/admin/dashboard' }

export default function Login() {
  const navigate = useNavigate()
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [seconds, setSeconds] = useState(0)

  useEffect(() => {
    if (!seconds) return undefined
    const timer = window.setTimeout(() => setSeconds((value) => Math.max(0, value - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [seconds])

  async function submitLogin(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const role = await loginWithEmail(email, password)
      navigate(homes[role], { replace: true })
    } catch (reason) {
      setError(reason.code === 'auth/invalid-credential'
        ? 'The Gmail address or password is not correct.'
        : reason.code === 'auth/user-disabled'
          ? 'Account deactivated, contact the library.'
          : reason.message || 'We could not sign you in. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  async function submitReset(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      await requestPasswordReset(email)
      setMode('sent')
      setSeconds(30)
    } catch (reason) {
      setError(reason.message || 'We could not send the reset link. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  async function resend() {
    if (seconds || busy) return
    setError('')
    setBusy(true)
    try {
      await requestPasswordReset(email)
      setSeconds(30)
    } catch (reason) {
      setError(reason.message || 'The reset link could not be resent.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="login-page">
      <header className="login-brand">
        <div className="brand-mark" aria-hidden="true">⌂</div>
        <span>Hawthorne Library</span>
      </header>
      <div className="spine-row" aria-hidden="true">
        {['#7a2a2f', '#a9812f', '#315d4d', '#374c6a', '#8b5a3c', '#243c35', '#7a2a2f', '#a9812f'].map((color, index) => (
          <span key={index} style={{ '--spine': color }} />
        ))}
      </div>
      <section className="login-layout">
        <div className="login-intro">
          <p className="eyebrow">A quieter place to learn</p>
          <h1>Welcome back<br />to your library.</h1>
          <p className="intro-copy">A good book always knows its way home. Pick up where you left off.</p>
          <div className="intro-quote">
            <span className="quote-rule" />
            <p>“A library is not a luxury but one of the necessities of life.”</p>
            <span className="quote-attribution">— Henry Ward Beecher</span>
          </div>
        </div>
        <section className="library-card" aria-labelledby="login-title">
          <div className="card-top-rule" />
          {mode === 'login' && (
            <>
              <div className="card-heading">
                <span className="card-kicker">Member access</span>
                <h2 id="login-title">Sign in</h2>
                <p>Use your registered Gmail address.</p>
              </div>
              <form onSubmit={submitLogin} noValidate>
                <label htmlFor="email">Gmail address</label>
                <input id="email" type="email" autoComplete="username" placeholder="you@gmail.com" value={email} onChange={(event) => { setEmail(event.target.value); setError('') }} aria-invalid={Boolean(error)} />
                <label htmlFor="password">Password</label>
                <div className="password-field">
                  <input id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter your password" value={password} onChange={(event) => { setPassword(event.target.value); setError('') }} aria-invalid={Boolean(error)} />
                  <button type="button" className="text-button reveal-button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? 'Hide' : 'Show'}</button>
                </div>
                {error && <p className="form-error" role="alert">{error}</p>}
                <button className="primary-button login-submit" type="submit" disabled={busy}>
                  {busy ? <><span className="button-spinner" />Signing in…</> : 'Enter the library'}
                </button>
                <button className="text-button forgot-link" type="button" onClick={() => { setMode('reset'); setError('') }}>Forgot password?</button>
              </form>
              <div className="card-footer"><span>Hawthorne</span><span>Library card · Digital access</span></div>
            </>
          )}
          {mode === 'reset' && (
            <>
              <div className="card-heading"><span className="card-kicker">Account help</span><h2 id="login-title">Reset password</h2><p>We’ll send a secure reset link to your Gmail.</p></div>
              <form onSubmit={submitReset} noValidate>
                <label htmlFor="reset-email">Gmail address</label>
                <input id="reset-email" type="email" autoComplete="email" placeholder="you@gmail.com" value={email} onChange={(event) => { setEmail(event.target.value); setError('') }} aria-invalid={Boolean(error)} />
                {error && <p className="form-error" role="alert">{error}</p>}
                <button className="primary-button login-submit" type="submit" disabled={busy}>{busy ? <><span className="button-spinner" />Sending…</> : 'Send reset link'}</button>
                <button className="text-button forgot-link" type="button" onClick={() => { setMode('login'); setError('') }}>Back to sign in</button>
              </form>
              <div className="card-footer"><span>Hawthorne</span><span>Account services</span></div>
            </>
          )}
          {mode === 'sent' && (
            <div className="reset-success">
              <div className="mail-seal" aria-hidden="true">✉</div>
              <span className="card-kicker">A note is on its way</span>
              <h2 id="login-title">Check your email</h2>
              <p>If an account exists for <strong>{email}</strong>, a password reset link is on its way.</p>
              {error && <p className="form-error" role="alert">{error}</p>}
              <button className="primary-button login-submit" type="button" disabled={busy || seconds > 0} onClick={resend}>{busy ? <><span className="button-spinner" />Sending…</> : seconds > 0 ? `Resend in ${seconds}s` : 'Resend reset link'}</button>
              <button className="text-button forgot-link" type="button" onClick={() => { setMode('login'); setError('') }}>Back to sign in</button>
              <div className="card-footer"><span>Hawthorne</span><span>Account services</span></div>
            </div>
          )}
        </section>
      </section>
      <footer className="login-footer"><span>Quietly keeping knowledge in reach.</span><span>Need help? Visit the library desk.</span></footer>
    </main>
  )
}