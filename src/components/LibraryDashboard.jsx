import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useContext } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { BrowserQRCodeReader } from '@zxing/browser'
import AuthContext from '../contexts/AuthContext'
import { logout, requestPasswordReset } from '../services/authService'
import { saveStudentProfile, validateProfilePhoto } from '../services/profileService'
import {
  addCatalogBook,
  approveBorrowRequest,
  cancelBorrowRequest,
  createBorrowRequest,
  findBorrowRequest,
  publishStarterCatalog,
  watchBooks,
  watchBorrowRequest,
  watchPendingBorrowRequest,
  watchTransactions,
} from '../services/circulationService'

const navigation = {
  student: [
    ['dashboard', '⌂', 'Home'], ['profile', '♙', 'Profile'], ['qr', '▦', 'My QR'],
    ['borrowed', '▤', 'Borrowed books'], ['fines', '◉', 'Lost-book charges'], ['history', '↺', 'History'], ['catalog', '⌕', 'Catalog'],
  ],
  faculty: [
    ['dashboard', '⌂', 'Dashboard'], ['scan', '▦', 'Scan QR'], ['transactions', '↺', 'Transactions'],
    ['students', '♙', 'Students'], ['catalog', '⌕', 'Catalog'],
  ],
  admin: [
    ['dashboard', '⌂', 'Overview'], ['scan', '▦', 'Scan QR'], ['transactions', '↺', 'Transactions'],
    ['users', '♙', 'Users'], ['books', '▤', 'Books'], ['reports', '▥', 'Reports'],
    ['settings', '⚙', 'Settings'], ['audit', '≡', 'Audit log'],
  ],
}

const books = [
  { title: 'The Book of Delights', author: 'Ross Gay', category: 'Essays', due: 'Dec 01, 2026', status: 'Due soon', spine: '#7a2a2f' },
  { title: 'Braiding Sweetgrass', author: 'Robin Wall Kimmerer', category: 'Nature', due: 'Dec 04, 2026', status: 'On time', spine: '#315d4d' },
  { title: 'The Creative Act', author: 'Rick Rubin', category: 'Arts', due: 'Nov 19, 2026', status: 'Overdue', spine: '#a9812f' },
]
const sampleUsers = [
  { name: 'Amara Bennett', email: 'amara.bennett@gmail.com', role: 'Student', status: 'Active', id: 'STU-2026-0042' },
  { name: 'Noah Williams', email: 'noah.williams@gmail.com', role: 'Student', status: 'Active', id: 'STU-2026-0038' },
  { name: 'Dr. Helen Park', email: 'helen.park@gmail.com', role: 'Faculty', status: 'Active', id: 'FAC-2026-0012' },
]
const stats = {
  student: [['On loan', '2', 'books checked out'], ['Due soon', '1', 'in the next 7 days'], ['Lost-book charges', '$0.00', 'only if a book is lost']],
  faculty: [["Today's borrows", '18', 'across the library'], ["Today's returns", '12', 'books checked in'], ['Overdue', '07', 'needs a friendly reminder']],
  admin: [['Total books', '2,486', 'in the collection'], ['Borrowed', '318', 'currently on loan'], ['Available', '2,168', 'ready to discover'], ['Overdue', '24', 'across 19 members'], ['Students', '842', 'registered members'], ['Faculty', '46', 'registered members']],
}

function initials(name = 'Library member') {
  return name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
}

function BookCard({ book, action }) {
  const availableCopies = Number(book.availableCopies ?? book.available ?? 0)
  return (
    <article className="book-card" style={{ '--book-spine': book.spine || '#315d4d' }}>
      <span className="book-ribbon" aria-hidden="true" />
      <span className="book-category">{book.category}</span>
      <h3><button className="book-title-button" type="button" onClick={action}>{book.title}</button></h3>
      <p className="book-author">{book.author}</p>
      {book.due && <div className={`book-status ${book.status.toLowerCase().replace(' ', '-')}`}><span />{book.status} · {book.due}</div>}
      {!book.due && <div className="book-availability">{availableCopies} {availableCopies === 1 ? 'copy' : 'copies'} available</div>}
      {action && <button className="small-link" onClick={action}>View details <span aria-hidden="true">→</span></button>}
    </article>
  )
}

function MetricCard({ label, value, note, icon, onClick }) {
  return <button className="metric-card" onClick={onClick}><span className="metric-icon">{icon}</span><span className="metric-label">{label}</span><strong>{value}</strong><span className="metric-note">{note}</span></button>
}

function Modal({ title, children, onCancel, onConfirm, confirmLabel = 'Confirm', busy, destructive = false }) {
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onCancel() }}>
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <button className="modal-close" type="button" aria-label="Close dialog" onClick={onCancel} disabled={busy}>×</button>
        <span className="eyebrow">Please confirm</span><h2 id="modal-title">{title}</h2>
        <div className="modal-copy">{children}</div>
        <div className="modal-actions"><button className="secondary-button" type="button" onClick={onCancel} disabled={busy}>Cancel</button><button className={destructive ? 'danger-button' : 'primary-button'} type="button" onClick={onConfirm} disabled={busy}>{busy && <span className="button-spinner" />}{busy ? 'Working…' : confirmLabel}</button></div>
      </section>
    </div>
  )
}

export default function LibraryDashboard({ role }) {
  const { user, updateUser } = useContext(AuthContext)
  const navigate = useNavigate()
  const [section, setSection] = useState('dashboard')
  const sectionHistory = useRef([])
  const [toast, setToast] = useState(null)
  const [busy, setBusy] = useState('')
  const [profileName, setProfileName] = useState(user?.name || '')
  const [profilePhoto, setProfilePhoto] = useState(null)
  const [profilePhotoError, setProfilePhotoError] = useState('')
  const [profileSaveProgress, setProfileSaveProgress] = useState(null)
  const [photoPreview, setPhotoPreview] = useState(user?.photoURL || '')
  const photoPreviewUrl = useRef('')
  const [modal, setModal] = useState(null)
  const [query, setQuery] = useState('')
  const [dark, setDark] = useState(false)
  const [qrSeconds, setQrSeconds] = useState(0)
  const [fullQr, setFullQr] = useState(false)
  const [camera, setCamera] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [catalogError, setCatalogError] = useState('')
  const [detail, setDetail] = useState('')
  const [selectedBook, setSelectedBook] = useState(null)
  const [selectedMember, setSelectedMember] = useState(null)
  const [activeBorrowRequest, setActiveBorrowRequest] = useState(null)
  const [scannedBorrowRequest, setScannedBorrowRequest] = useState(null)
  const [borrowSuccess, setBorrowSuccess] = useState(null)
  const [users, setUsers] = useState(sampleUsers)
  const [activity, setActivity] = useState([])
  const [transactionError, setTransactionError] = useState('')
  const [lossCharges, setLossCharges] = useState([])
  const [auditEntries, setAuditEntries] = useState([])
  const [bookList, setBookList] = useState([])
  const scannerControls = useRef(null)
  const videoElement = useRef(null)
  const toastTimer = useRef(null)

  const name = user?.name || (role === 'student' ? 'Library member' : role === 'faculty' ? 'Library faculty' : 'Library administrator')
  const nav = navigation[role]
  const currentLabel = nav.find((item) => item[0] === section)?.[2] || 'Overview'
  const filteredBooks = useMemo(() => bookList.filter((book) => `${book.title} ${book.author} ${book.category}`.toLowerCase().includes(query.toLowerCase())), [bookList, query])
  const filteredUsers = useMemo(() => users.filter((item) => `${item.name} ${item.email} ${item.id}`.toLowerCase().includes(query.toLowerCase())), [users, query])
  const myLoans = useMemo(() => activity.filter((item) => item.studentUid === user.uid && item.status !== 'Returned'), [activity, user.uid])

  useEffect(() => () => {
    if (photoPreviewUrl.current) URL.revokeObjectURL(photoPreviewUrl.current)
  }, [])

  useEffect(() => watchBooks((booksSnapshot) => {
    setBookList(booksSnapshot)
    setCatalogLoading(false)
    setCatalogError('')
  }, (error) => {
    setCatalogLoading(false)
    setCatalogError(error.message || 'The catalog could not be loaded.')
  }), [])

  useEffect(() => watchTransactions(role, user.uid, (records) => {
    setActivity(records)
    setTransactionError('')
  }, (error) => {
    setTransactionError(error.message || 'Transactions could not be loaded.')
  }), [role, user.uid])

  useEffect(() => {
    if (section !== 'qr' || !activeBorrowRequest || activeBorrowRequest.status !== 'pending') return undefined
    const timer = window.setInterval(() => {
      setQrSeconds(Math.max(0, Math.ceil((activeBorrowRequest.expiresAt - Date.now()) / 1000)))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [activeBorrowRequest, section])

  const notify = useCallback((message, type = 'success') => {
    setToast({ message, type })
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 4200)
  }, [])

  const handleScannedToken = useCallback(async (token) => {
    setCamera(false)
    setCameraError('')
    try {
      const request = await findBorrowRequest(token)
      setScannedBorrowRequest(request)
      setModal({ type: 'approve-borrow', request })
    } catch (error) {
      setCameraError(error.message || 'Invalid QR. Ask the student to create a new checkout request.')
    }
  }, [])

  useEffect(() => {
    if (!camera || !videoElement.current) return undefined
    let cancelled = false
    const reader = new BrowserQRCodeReader()
    reader.decodeFromVideoDevice(undefined, videoElement.current, (result, _error, controls) => {
      if (!result || cancelled) return
      controls.stop()
      scannerControls.current = null
      void handleScannedToken(result.getText())
    }).then((controls) => {
      if (cancelled) controls.stop()
      else scannerControls.current = controls
    }).catch((error) => {
      if (!cancelled) {
        setCamera(false)
        setCameraError(error.message || 'Camera access failed. Check browser permissions and try again.')
      }
    })
    return () => {
      cancelled = true
      scannerControls.current?.stop()
      scannerControls.current = null
    }
  }, [camera, handleScannedToken])

  useEffect(() => {
    if (!activeBorrowRequest?.id) return undefined
    return watchBorrowRequest(activeBorrowRequest.id, (request) => {
      setActiveBorrowRequest((current) => ({ ...current, ...request }))
      if (request.status === 'approved') {
        setFullQr(false)
        notify(`Your request for ${request.bookTitle} was approved.`, 'success')
      }
    }, (error) => notify(error.message || 'Could not refresh your borrow request.', 'error'))
  }, [activeBorrowRequest?.id, notify])

  useEffect(() => {
    if (role !== 'student' || activeBorrowRequest?.id) return undefined
    return watchPendingBorrowRequest(user.uid, (request) => {
      if (request) {
        setActiveBorrowRequest(request)
        setQrSeconds(Math.max(0, Math.ceil((request.expiresAt - Date.now()) / 1000)))
      }
    }, (error) => notify(error.message || 'Could not restore your checkout QR.', 'error'))
  }, [activeBorrowRequest?.id, notify, role, user.uid])

  async function runAction(key, operation, message) {
    setBusy(key)
    try {
      await new Promise((resolve) => window.setTimeout(resolve, 450))
      await operation?.()
      notify(message)
    } catch (error) {
      notify(error.message || 'That action could not be completed. Please try again.', 'error')
    } finally {
      setBusy('')
    }
  }

  async function saveProfile(event) {
    event.preventDefault()
    setBusy('profile-save')
    setProfileSaveProgress({ phase: profilePhoto ? 'preparing' : 'saving', percent: 0 })
    try {
      const updates = await saveStudentProfile(user, {
        name: profileName,
        photo: profilePhoto,
        onPhotoProgress: (phase, percent) => setProfileSaveProgress({ phase, percent }),
      })
      updateUser(updates)
      if (photoPreviewUrl.current) {
        URL.revokeObjectURL(photoPreviewUrl.current)
        photoPreviewUrl.current = ''
      }
      setPhotoPreview(updates.photoURL || user.photoURL || '')
      setProfilePhoto(null)
      setProfilePhotoError('')
      notify('Your profile was updated.')
    } catch (error) {
      notify(error.message || 'Your profile could not be updated. Please try again.', 'error')
    } finally {
      setBusy('')
      setProfileSaveProgress(null)
    }
  }

  function selectProfilePhoto(event) {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      validateProfilePhoto(file)
      if (photoPreviewUrl.current) URL.revokeObjectURL(photoPreviewUrl.current)
      photoPreviewUrl.current = URL.createObjectURL(file)
      setPhotoPreview(photoPreviewUrl.current)
      setProfilePhoto(file)
      setProfilePhotoError('')
    } catch (error) {
      event.target.value = ''
      setProfilePhotoError(error.message)
    }
  }

  function openCamera() {
    setCameraError('')
    setCamera(true)
  }

  function exportRows(rows, filename) {
    if (!rows.length) throw new Error('There are no rows to export.')
    const csv = [Object.keys(rows[0]).join(','), ...rows.map((row) => Object.values(row).map((value) => `"${String(value).replaceAll('"', '""')}"`).join(','))].join('\n')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    link.download = filename
    link.click()
    URL.revokeObjectURL(link.href)
  }

  async function logoutNow() {
    setBusy('logout')
    try {
      await logout()
      setModal(null)
      notify('You have safely signed out.')
      navigate('/login', { replace: true })
    } catch (error) {
      notify(error.message || 'Could not sign out. Please try again.', 'error')
    } finally {
      setBusy('')
    }
  }

  function addUser(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') || '').trim().toLowerCase()
    if (!/^[^\s@]+@gmail\.com$/.test(email)) throw new Error('Enter a valid Gmail address ending in @gmail.com.')
    if (users.some((item) => item.email === email)) throw new Error('An account already uses this Gmail address.')
    const accountRole = String(form.get('role'))
    const userId = `${accountRole === 'Student' ? 'STU' : 'FAC'}-2026-${String(users.length + 43).padStart(4, '0')}`
    setUsers((current) => [...current, { name: String(form.get('name')), email, role: accountRole, status: 'Invite pending', id: userId }])
    setModal(null)
    notify(`User added with ID ${userId}. Connect an admin service to deliver the invite.`)
  }

  async function addBook(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy('add-book')
    try {
      await addCatalogBook({
        title: String(form.get('title')).trim(),
        author: String(form.get('author')).trim(),
        category: String(form.get('category')).trim(),
        copies: Number(form.get('copies')),
        shelfLocation: String(form.get('shelfLocation') || '').trim(),
      })
      setModal(null)
      notify('Book added to the Firestore catalog.')
    } catch (error) {
      notify(error.message || 'The book could not be added.', 'error')
    } finally {
      setBusy('')
    }
  }

  async function confirmBorrowRequest() {
    if (!selectedBook) return
    setBusy('borrow-request')
    try {
      const request = await createBorrowRequest(user, selectedBook)
      setActiveBorrowRequest(request)
      setQrSeconds(Math.ceil((request.expiresAt - Date.now()) / 1000))
      setModal(null)
      goTo('qr')
      notify('Borrow request created. Show this QR to a faculty member.')
    } catch (error) {
      notify(error.message || 'Could not create the borrow request.', 'error')
    } finally {
      setBusy('')
    }
  }

  async function confirmScannedBorrow() {
    if (!scannedBorrowRequest) return
    setBusy('approve-borrow')
    try {
      const issued = await approveBorrowRequest(scannedBorrowRequest.id, user.uid)
      const date = new Intl.DateTimeFormat('en', { month: 'short', day: '2-digit', year: 'numeric' }).format(new Date())
      setActivity((current) => [{ type: 'Borrow', title: issued.bookTitle, member: scannedBorrowRequest.studentName, date, status: 'On time' }, ...current])
      setBorrowSuccess({ ...issued, studentName: scannedBorrowRequest.studentName, studentUserId: scannedBorrowRequest.studentUserId })
      setScannedBorrowRequest(null)
      setModal(null)
      notify(`Loan recorded. Due ${new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(issued.dueAt)}.`)
    } catch (error) {
      notify(error.message || 'The loan could not be approved.', 'error')
    } finally {
      setBusy('')
    }
  }

  async function confirmCancelBorrowRequest() {
    if (!activeBorrowRequest?.id) return
    setBusy('cancel-borrow')
    try {
      await cancelBorrowRequest(activeBorrowRequest.id)
      setActiveBorrowRequest(null)
      setFullQr(false)
      setModal(null)
      sectionHistory.current.pop()
      setSection('catalog')
      notify('Borrow request cancelled.')
    } catch (error) {
      notify(error.message || 'The borrow request could not be cancelled.', 'error')
    } finally {
      setBusy('')
    }
  }

  function submitCirculation(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const action = modal.action
    const reason = String(form.get('reason') || '').trim()
    const selectedBook = String(form.get('book') || books[0].title)
    const memberEmail = selectedMember?.email || user?.email
    const memberName = selectedMember?.name || name
    const replacementCost = Number(form.get('replacementCost'))
    const sensitiveAction = action.includes('Override') || action.includes('Waive') || action.includes('Report book lost')
    if (sensitiveAction && !reason) {
      notify('A written reason is required for this sensitive action.', 'error')
      return
    }
    if (action.includes('Report book lost') && (!Number.isFinite(replacementCost) || replacementCost <= 0)) {
      notify('Enter a replacement charge greater than zero for the lost book.', 'error')
      return
    }
    const date = new Intl.DateTimeFormat('en', { month: 'short', day: '2-digit', year: 'numeric' }).format(new Date())
    if (action.includes('Report book lost')) {
      setLossCharges((current) => [...current, { id: crypto.randomUUID(), book: selectedBook, member: memberName, memberEmail, amount: replacementCost, status: 'Outstanding', date, reason }])
    } else if (action.includes('Mark lost-book charge paid') || action.includes('Waive lost-book charge')) {
      const charge = lossCharges.find((item) => item.book === selectedBook && item.memberEmail === memberEmail && item.status === 'Outstanding')
      if (!charge) {
        notify('There is no outstanding lost-book charge for this title.', 'error')
        return
      }
      setLossCharges((current) => current.map((item) => item.id === charge.id
        ? { ...item, status: action.includes('Waive') ? 'Waived' : 'Paid', settledDate: date }
        : item))
    }
    setActivity((current) => [{ type: action, title: selectedBook, member: memberName, date, status: action.includes('Return') ? 'Returned' : action.includes('Report book lost') ? 'Lost-book charge' : 'On time' }, ...current])
    if (role === 'admin') {
      setAuditEntries((current) => [{ date, action, member: memberName, details: reason || selectedBook }, ...current])
    }
    setModal(null)
    notify(action.includes('Report book lost')
      ? `Lost-book replacement charge of $${replacementCost.toFixed(2)} recorded.`
      : `${action} recorded in this session. Connect the circulation service to persist the transaction.`)
  }

  function goTo(sectionName) {
    if (sectionName !== section) sectionHistory.current.push(section)
    setSection(sectionName)
    setQuery('')
    setDetail('')
    if (sectionName !== 'scan') setSelectedMember(null)
    if (sectionName !== 'scan') closeCamera()
  }

  function goBack() {
    const previousSection = sectionHistory.current.pop()
    if (previousSection) {
      setSection(previousSection)
      setQuery('')
      setDetail('')
      closeCamera()
      return
    }
    notify('You are already at your dashboard home.', 'info')
  }

  function closeCamera() {
    scannerControls.current?.stop()
    scannerControls.current = null
    setCamera(false)
  }

  function heading() {
    const title = section === 'dashboard' ? (role === 'student' ? `Good afternoon, ${name.split(' ')[0]}` : role === 'admin' ? 'Library overview' : 'A good day at the desk') : currentLabel
    const subtitle = section === 'dashboard' ? 'A little time among books is always time well spent.' : `Your library, thoughtfully kept. / ${currentLabel}`
    return <div className="page-heading"><div><button className="heading-back" onClick={goBack}>← Back</button><div className="breadcrumb"><button onClick={() => goTo('dashboard')}>Home</button><span>/</span><span>{currentLabel}</span></div><h1>{title}</h1><p>{subtitle}</p></div><div className="today-date"><span className="date-flower">✳</span>{new Intl.DateTimeFormat('en', { weekday: 'long', month: 'short', day: 'numeric' }).format(new Date())}</div></div>
  }

  function renderDashboard() {
    return <>
      {role === 'student' && <div className="welcome-strip"><div><span className="eyebrow">Your reading room</span><h2>Make room for a new story.</h2><p>Browse the shelves or pick up where you left off.</p></div><button className="primary-button" onClick={() => goTo('catalog')}>Explore the catalog <span>→</span></button></div>}
      {role === 'faculty' && <div className="welcome-strip"><div><span className="eyebrow">Circulation desk</span><h2>Keep the shelves in motion.</h2><p>Scan a member’s checkout card or look them up by name.</p></div><div className="button-row"><button className="primary-button" onClick={() => goTo('scan')}>▦ Scan QR</button><button className="secondary-button" onClick={() => { goTo('scan'); setCameraError('Search by name, Gmail, or User ID below.') }}>⌕ Search student</button></div></div>}
      <div className={`metrics-grid metrics-${role}`}>{stats[role].map(([label, defaultValue, note], index) => {
        const outstanding = role === 'student' && index === 2
          ? lossCharges.filter((charge) => charge.memberEmail === user?.email && charge.status === 'Outstanding').reduce((total, charge) => total + charge.amount, 0)
          : null
        const value = role === 'student' && index === 0 ? String(myLoans.length)
          : role === 'student' && index === 1 ? String(myLoans.filter((loan) => loan.dueAt && new Date(loan.dueAt) - Date.now() <= 7 * 24 * 60 * 60 * 1000 && new Date(loan.dueAt) >= new Date()).length)
            : outstanding === null ? defaultValue : `$${outstanding.toFixed(2)}`
        return <MetricCard key={label} label={label} value={value} note={note} icon={['▤', '↗', '◉', '⌂', '♙', '✳'][index]} onClick={() => goTo(role === 'student' ? (index === 2 ? 'fines' : 'borrowed') : role === 'admin' ? (index >= 4 ? 'users' : 'books') : 'transactions')} />
      })}</div>
      <div className="section-title-row"><div><span className="eyebrow">{role === 'student' ? 'Picked for you' : 'At a glance'}</span><h2>{role === 'student' ? 'From the shelves' : 'Today at Hawthorne'}</h2></div>{role === 'student' && <button className="text-button" onClick={() => goTo('catalog')}>View all titles →</button>}</div>
      <div className="book-grid">{bookList.slice(0, 3).map((book) => <BookCard key={book.id} book={book} action={() => { goTo('catalog'); setSelectedBook(book); setDetail(book.title) }} />)}</div>
      {role !== 'student' && <section className="table-card"><div className="table-heading"><div><span className="eyebrow">The latest entries</span><h2>Recent transactions</h2></div><button className="text-button" onClick={() => goTo('transactions')}>All transactions →</button></div>{renderTransactions(true)}</section>}
    </>
  }

  function renderTransactions(compact = false) {
    return <div className="table-scroll">{transactionError && <p className="form-error" role="alert">{transactionError}</p>}<table><thead><tr><th>Transaction</th><th>Book</th><th>Member</th><th>Date</th><th>Status</th></tr></thead><tbody>{activity.map((item, index) => <tr key={item.id || `${item.title}-${index}`} onClick={() => setDetail(item.title)}><td><span className="transaction-type">{item.type}</span></td><td className="table-book">{item.title}</td><td>{item.member}</td><td>{item.date}</td><td><span className={`pill ${item.status.toLowerCase().replace(' ', '-')}`}>{item.status}</span></td></tr>)}</tbody></table>{!activity.length && <div className="empty-state"><div className="empty-illustration">↺</div><h2>No transactions yet</h2><p>Completed checkouts will appear here.</p></div>}{!compact && <div className="table-actions"><button className="secondary-button" onClick={() => runAction('export', () => exportRows(activity, 'library-transactions.csv'), 'Transactions exported as CSV.')}>{busy === 'export' ? <span className="button-spinner" /> : '↓'} Export</button></div>}</div>
  }

  function renderStudentResult() {
    if (!selectedMember) return null
    const outstandingCharges = lossCharges.filter((charge) => charge.memberEmail === selectedMember.email && charge.status === 'Outstanding')
    const total = outstandingCharges.reduce((sum, charge) => sum + charge.amount, 0)
    return <div className="student-result"><div className="student-result-heading"><span className="mini-avatar">{initials(selectedMember.name)}</span><div><span className="eyebrow">Student result</span><h3>{selectedMember.name}</h3><span>{selectedMember.id} · {selectedMember.email}</span></div><span className="pill on-time">Active</span></div><div className="result-summary"><span>Borrowed books<strong>2</strong></span><span>Overdue items<strong>0</strong></span><span>Lost-book charges<strong>${total.toFixed(2)}</strong></span></div><div className="button-row result-actions"><button className="primary-button" onClick={() => setModal({ type: 'circulation', action: 'Borrow Book' })}>Borrow book</button><button className="secondary-button" onClick={() => setModal({ type: 'circulation', action: 'Return Book' })}>Return book</button><button className="secondary-button" onClick={() => setModal({ type: 'circulation', action: 'Renew Book' })}>Renew book</button><button className="secondary-button" onClick={() => setModal({ type: 'circulation', action: 'Report book lost' })}>Report book lost</button>{role === 'admin' && <button className="secondary-button" onClick={() => setModal({ type: 'circulation', action: 'Override blocked borrow' })}>Override</button>}</div>{role === 'admin' && outstandingCharges.length > 0 && <div className="button-row result-actions"><button className="secondary-button" onClick={() => setModal({ type: 'circulation', action: 'Waive lost-book charge' })}>Waive lost-book charge</button><button className="secondary-button" onClick={() => setModal({ type: 'circulation', action: 'Mark lost-book charge paid' })}>Mark charge paid</button></div>}<p className="notice-text">Borrowing and overdue returns are free. Only reported lost books receive a replacement charge. Transactions are a UI preview until connected to the circulation service.</p></div>
  }

  function renderScanPage() {
    if (borrowSuccess) {
      const dueDate = borrowSuccess.dueAt instanceof Date
        ? borrowSuccess.dueAt
        : borrowSuccess.dueAt?.toDate?.() || new Date(borrowSuccess.dueAt)
      return <section className="scan-card loan-success-card"><span className="eyebrow">Checkout complete</span><div className="borrow-stamp">BORROWED</div><h2>{borrowSuccess.bookTitle}</h2><p>Issued to <strong>{borrowSuccess.studentName}</strong> · {borrowSuccess.studentUserId}</p><p>Return by {dueDate.toLocaleDateString()} · No borrowing fee</p><p className="transaction-reference">Transaction record · {borrowSuccess.transactionId}</p><button className="primary-button" onClick={() => setBorrowSuccess(null)}>Done · scan another</button></section>
    }
    return <section className="scan-card"><div className="scan-illustration">▦</div><span className="eyebrow">Checkout desk</span><h2>Scan a borrow request</h2><p>Ask the student to open their checkout QR for the selected book. Scanning loads the pending request for your review.</p>{cameraError && <p className="form-error" role="alert">{cameraError}</p>}{camera ? <div className="camera-ready"><video className="camera-video" ref={videoElement} autoPlay playsInline muted aria-label="Faculty QR scanner camera preview" /><p>Hold the student’s QR inside the camera frame.</p><button className="secondary-button" onClick={closeCamera}>Close scanner</button></div> : <button className="primary-button" onClick={openCamera}>Open QR scanner</button>}<div className="scan-divider"><span>or search a student</span></div><label className="search-field"><span>⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, Gmail or User ID" /></label>{query && <div className="search-results">{sampleUsers.filter((item) => `${item.name} ${item.email} ${item.id}`.toLowerCase().includes(query.toLowerCase())).map((item) => <button key={item.id} onClick={() => { setSelectedMember(item); notify(`Member record opened for ${item.name}.`) }}><span className="mini-avatar">{initials(item.name)}</span><span><strong>{item.name}</strong><small>{item.id} · {item.email}</small></span><span>→</span></button>)}</div>}{renderStudentResult()}</section>
  }

  function renderContent() {
    if (section === 'dashboard') return renderDashboard()
    if (section === 'profile') return (
      <section className="profile-card">
        <form className="profile-form" onSubmit={saveProfile}>
          <div className="profile-avatar">{photoPreview ? <img src={photoPreview} alt={`${profileName || name}'s profile`} /> : initials(profileName || name)}</div>
          <label className="profile-photo-picker">Choose profile picture<input type="file" accept="image/jpeg,image/png,image/webp" onChange={selectProfilePhoto} disabled={busy === 'profile-save'} /><span>JPG, PNG, or WebP · up to 5 MB</span></label>
          {profilePhotoError && <p className="form-error" role="alert">{profilePhotoError}</p>}
          <span className="eyebrow">Library member</span>
          <h2>{name}</h2>
          <label className="profile-name-field">Name<input value={profileName} onChange={(event) => setProfileName(event.target.value)} maxLength={100} required /></label>
          <div className="profile-fields">
            <div><span>Gmail address</span><strong>{user?.email}</strong></div>
            <div><span>User ID</span><strong>{user?.userId || 'Assigned by the library'}</strong></div>
            <div><span>Member since</span><strong>Library membership</strong></div>
            <div><span>Account status</span><strong className="status-live">Active</strong></div>
          </div>
          <div className="profile-actions">
            <button className="primary-button" type="submit" disabled={busy === 'profile-save' || Boolean(profilePhotoError)}>{busy === 'profile-save' ? <><span className="button-spinner" />Saving…</> : 'Save profile'}</button>
            <button className="secondary-button" type="button" disabled={busy === 'password-reset'} onClick={() => runAction('password-reset', () => requestPasswordReset(user.email), 'A secure password reset link was sent to your Gmail.')}>{busy === 'password-reset' ? <span className="button-spinner" /> : null}Change password</button>
          </div>
          {profileSaveProgress && <div className="profile-progress" role="status" aria-live="polite"><span>{profileSaveProgress.phase === 'preparing' ? 'Optimizing picture…' : profileSaveProgress.phase === 'uploading' ? `Uploading picture · ${profileSaveProgress.percent}%` : 'Saving profile…'}</span>{profileSaveProgress.phase === 'uploading' && <progress max="100" value={profileSaveProgress.percent} aria-label="Profile picture upload progress" />}</div>}
        </form>
      </section>
    )
    if (section === 'qr') {
      if (!activeBorrowRequest) return <div className="empty-state"><div className="empty-illustration">▦</div><h2>No checkout QR yet</h2><p>Choose an available book in the catalog and confirm your borrow request to get a QR for the faculty desk.</p><button className="primary-button" onClick={() => goTo('catalog')}>Browse catalog</button></div>
      if (activeBorrowRequest.status === 'approved') return <section className="qr-card"><span className="eyebrow">Checkout confirmed</span><div className="borrow-stamp">BORROWED</div><h2>{activeBorrowRequest.bookTitle}</h2><p>Your faculty member approved this request and recorded the loan. Please return the book by {activeBorrowRequest.dueAt?.toDate ? activeBorrowRequest.dueAt.toDate().toLocaleDateString() : activeBorrowRequest.dueAt ? new Date(activeBorrowRequest.dueAt).toLocaleDateString() : 'the due date shown in your account'}.</p><p className="notice-text">Borrowing is free. No fee is charged for an overdue return.</p><button className="primary-button" onClick={() => { setActiveBorrowRequest(null); setFullQr(false); goTo('borrowed') }}>Done</button></section>
      if (qrSeconds <= 0) return <div className="empty-state"><div className="empty-illustration">▦</div><h2>Checkout QR expired</h2><p>For your security, this QR was only valid for five minutes. Choose your book again to request a fresh checkout QR.</p><button className="primary-button" onClick={() => { setActiveBorrowRequest(null); goTo('catalog') }}>Browse catalog</button></div>
      return <section className="qr-card"><span className="eyebrow">Checkout card · {name}</span><h2>{activeBorrowRequest.bookTitle}</h2><p>Show this private, one-time QR to a faculty member. It contains a short-lived request token, not your Gmail address or User ID.</p><div className="qr-placeholder"><QRCodeSVG value={activeBorrowRequest.token} size={188} level="M" marginSize={0} aria-label="Short-lived borrow request QR code" /></div><span className="token-caption">Waiting for faculty approval · expires in {qrSeconds}s</span><div className="button-row"><button className="secondary-button" onClick={() => setFullQr(true)}>⛶ Fullscreen</button><button className="secondary-button" onClick={() => setModal({ type: 'cancel-borrow' })}>Cancel request</button></div><p className="notice-text">The faculty member will verify this request and record the loan before the book is checked out.</p></section>
    }
    if (section === 'borrowed') {
      if (!myLoans.length) return <div className="empty-state"><div className="empty-illustration">▤</div><h2>No borrowed books yet</h2><p>Your approved checkouts will appear here.</p><button className="primary-button" onClick={() => goTo('catalog')}>Browse catalog</button></div>
      return <div className="borrowed-list"><div className="section-title-row"><div><span className="eyebrow">Your checkout list</span><h2>Borrowed books</h2></div></div><div className="book-grid">{myLoans.map((loan) => <BookCard key={loan.id} book={{ title: loan.title, author: 'Hawthorne Library', category: 'On loan', due: loan.dueAt ? new Date(loan.dueAt).toLocaleDateString() : 'Due date pending', status: loan.status, spine: '#315d4d' }} action={() => setDetail(loan.title)} />)}</div>{detail && <div className="inline-detail"><button className="modal-close" onClick={() => setDetail('')}>×</button><span className="eyebrow">Book details</span><h3>{detail}</h3><p>Borrowing is free. No fee is charged for overdue returns.</p></div>}</div>
    }
    if (section === 'fines') {
      const myCharges = lossCharges.filter((charge) => charge.memberEmail === user?.email)
      const outstanding = myCharges.filter((charge) => charge.status === 'Outstanding').reduce((total, charge) => total + charge.amount, 0)
      return <section className="table-card"><div className="table-heading"><div><span className="eyebrow">Account standing</span><h2>Lost-book charges</h2></div><span className="fine-total">${outstanding.toFixed(2)} outstanding</span></div><p className="subtle-copy">Borrowing is free, and overdue returns have no fee. A charge applies only when a borrowed book is reported lost. Pay outstanding replacement charges at the library counter.</p>{myCharges.length ? myCharges.map((charge) => <div className="fine-line" key={charge.id}><span>{charge.book} · {charge.status}{charge.settledDate ? ` on ${charge.settledDate}` : ''}</span><strong>${charge.amount.toFixed(2)}</strong></div>) : <div className="empty-state"><div className="empty-illustration">▤</div><h2>No lost-book charges</h2><p>You have no replacement charges to pay. Borrowing and returning books is free.</p></div>}</section>
    }
    if (section === 'history') return <section className="table-card"><div className="table-heading"><div><span className="eyebrow">Your reading record</span><h2>Past transactions</h2></div><input className="filter-date" type="month" aria-label="Filter history by month" onChange={() => notify('History date filter applied.')} /></div>{renderTransactions(true)}</section>
    if (section === 'catalog' || section === 'books') return <section className="catalog-section"><div className="catalog-tools"><label className="search-field"><span aria-hidden="true">⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search title, author or category" aria-label="Search catalog" /></label><select aria-label="Filter by category" onChange={() => notify('Catalog category filter updated.')}><option>All categories</option><option>Essays</option><option>Fiction</option><option>Nature</option><option>Arts</option></select>{role === 'admin' && <button className="primary-button" onClick={() => setModal({ type: 'add-book' })}>＋ Add book</button>}</div>{catalogError && <p className="form-error" role="alert">{catalogError}</p>}{detail && selectedBook && <div className="inline-detail"><button className="modal-close" onClick={() => { setDetail(''); setSelectedBook(null) }}>×</button><span className="eyebrow">Catalog detail</span><h3>{selectedBook.title}</h3><p>{selectedBook.author} · {selectedBook.category} · {Number(selectedBook.availableCopies) || 0} copies available</p>{role === 'student' && <><p>Borrowing is free. Show your checkout QR to a faculty member for approval.</p><button className="primary-button" type="button" disabled={Number(selectedBook.availableCopies) < 1} onClick={() => setModal({ type: 'borrow-request', book: selectedBook })}>{Number(selectedBook.availableCopies) < 1 ? 'Currently unavailable' : 'Request to borrow'}</button></>}</div>}{catalogLoading ? <div className="empty-state"><span className="page-spinner" /><p>Opening the catalog…</p></div> : <div className="book-grid">{filteredBooks.map((book) => <BookCard key={book.id} book={book} action={() => { setSelectedBook(book); setDetail(book.title) }} />)}</div>}{!catalogLoading && !filteredBooks.length && <div className="empty-state"><div className="empty-illustration">▤</div><h2>{query ? 'No titles found' : role === 'admin' ? 'Your catalog is empty' : 'The catalog is being prepared'}</h2><p>{query ? 'Try a different title, author, or category.' : role === 'admin' ? 'Add a title, or publish the starter catalog for students to browse.' : 'Please check back after library staff publish the book catalog.'}</p>{query ? <button className="secondary-button" onClick={() => setQuery('')}>Clear search</button> : role === 'admin' && <div className="button-row"><button className="secondary-button" disabled={busy === 'seed-catalog'} onClick={() => runAction('seed-catalog', async () => { const seeded = await publishStarterCatalog(); if (!seeded) throw new Error('The books collection already contains records.') }, 'The starter catalog is now available in Firestore.')}>{busy === 'seed-catalog' ? <span className="button-spinner" /> : null}Publish starter catalog</button><button className="primary-button" onClick={() => setModal({ type: 'add-book' })}>＋ Add book</button></div>}</div>}</section>
    if (section === 'scan') return renderScanPage()
    if (section === 'students') return <section className="table-card"><div className="table-heading"><div><span className="eyebrow">Member directory</span><h2>Find a student</h2></div></div><div className="catalog-tools"><label className="search-field"><span>⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name, Gmail or User ID" /></label></div>{renderUsersTable(sampleUsers.filter((item) => `${item.name} ${item.email} ${item.id}`.toLowerCase().includes(query.toLowerCase())))}</section>
    if (section === 'transactions') return <section className="table-card"><div className="table-heading"><div><span className="eyebrow">Circulation ledger</span><h2>Transactions</h2></div><div className="table-toolbar"><input className="filter-date" type="date" aria-label="Filter by date" onChange={() => notify('Date filter applied.')} /><select aria-label="Filter transaction status" onChange={() => notify('Status filter applied.')}><option>All statuses</option><option>On time</option><option>Overdue</option><option>Returned</option></select></div></div>{renderTransactions()}</section>
    if (section === 'users') return <section className="table-card"><div className="table-heading"><div><span className="eyebrow">Account register</span><h2>Users</h2></div><button className="primary-button" onClick={() => setModal({ type: 'add-user' })}>＋ Add user</button></div><div className="catalog-tools"><label className="search-field"><span>⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, Gmail or User ID" /></label><select aria-label="Filter user roles" onChange={() => notify('Role filter updated.')}><option>All roles</option><option>Student</option><option>Faculty</option><option>Admin</option></select><select aria-label="Filter account status" onChange={() => notify('Account status filter updated.')}><option>All statuses</option><option>Active</option><option>Inactive</option></select></div>{renderUsersTable(filteredUsers)}</section>
    if (section === 'reports') return <section className="table-card report-card"><span className="eyebrow">Library intelligence</span><h2>Prepare a report</h2><p className="subtle-copy">Choose a ledger to explore. Reports are shown with sample circulation data.</p><div className="report-controls"><select aria-label="Choose report"><option>Most borrowed books</option><option>Overdue list</option><option>Lost-book replacement charges</option><option>Activity by date range</option><option>Active students</option></select><input type="date" aria-label="Report start date" /><input type="date" aria-label="Report end date" /><button className="primary-button" onClick={() => notify('Report generated from the current circulation records.')}>Generate report</button></div><div className="report-result"><h3>Most borrowed books</h3><p>Braiding Sweetgrass · 28 loans</p><p>The Overstory · 22 loans</p><button className="secondary-button" onClick={() => runAction('report-export', () => exportRows(activity, 'library-report.csv'), 'Report exported as CSV.')}>↓ Export CSV</button></div></section>
    if (section === 'settings') return <section className="table-card settings-card"><span className="eyebrow">Circulation preferences</span><h2>Library settings</h2><form onSubmit={(event) => { event.preventDefault(); setModal({ type: 'settings' }) }}><div className="settings-grid">{[['Loan period (days)', '14'], ['Renewal limit', '2'], ['Student borrow limit', '5'], ['Faculty borrow limit', '10'], ['Session timeout (minutes)', '30']].map(([label, value]) => <label key={label}>{label}<input type="number" min="0" defaultValue={value} /></label>)}</div><p className="subtle-copy">Borrowing and late returns are free. Replacement charges are entered only when a borrowed title is reported lost.</p><div className="button-row"><button className="primary-button" type="submit">Save settings</button><button className="secondary-button" type="button" onClick={() => setModal({ type: 'defaults' })}>Reset to defaults</button></div></form></section>
    if (section === 'audit') return <section className="table-card"><div className="table-heading"><div><span className="eyebrow">Immutable record</span><h2>Audit log</h2></div><button className="secondary-button" onClick={() => runAction('audit-export', () => exportRows(auditEntries.length ? auditEntries : activity, 'library-audit-log.csv'), 'Audit log exported as CSV.')}>↓ Export</button></div><p className="subtle-copy">Sensitive actions are recorded with an actor, timestamp, and details.</p>{auditEntries.map((item, index) => <div className="audit-line" key={`${item.action}-${index}`}><time>{item.date}</time><strong>{item.action}</strong><span>{item.member} · {item.details}</span></div>)}<div className="audit-line"><time>Nov 17, 2026 · 10:42 am</time><strong>Book returned</strong><span>Faculty account · The Dispossessed</span></div><div className="audit-line"><time>Nov 17, 2026 · 9:18 am</time><strong>Member sign-in</strong><span>STU-2026-0042 · Successful</span></div><div className="audit-line"><time>Nov 16, 2026 · 4:32 pm</time><strong>Settings updated</strong><span>Admin account · Loan period</span></div></section>
    return null
  }

  function renderUsersTable(rows) {
    return <div className="table-scroll"><table><thead><tr><th>Member</th><th>User ID</th><th>Role</th><th>Status</th><th>Record</th></tr></thead><tbody>{rows.map((item) => <tr key={item.id}><td><span className="user-cell"><span className="mini-avatar">{initials(item.name)}</span><span><strong>{item.name}</strong><small>{item.email}</small></span></span></td><td>{item.id}</td><td>{item.role}</td><td><span className="pill on-time">{item.status}</span></td><td><button className="small-link" onClick={() => notify(`${item.name} · ${item.id} · ${item.status}`)}>View →</button></td></tr>)}</tbody></table>{!rows.length && <div className="empty-state"><div className="empty-illustration">♙</div><h2>No matching members</h2><p>Try another name, Gmail address, or User ID.</p></div>}</div>
  }

  return (
    <div className={`library-app${dark ? ' dark-mode' : ''}`}>
      {toast && <div className={`toast toast-${toast.type}`} role="status">{toast.type === 'success' ? '✓' : '!'} {toast.message}<button aria-label="Dismiss notification" onClick={() => setToast(null)}>×</button></div>}
      <aside className="sidebar">
        <button className="sidebar-brand" onClick={() => goTo('dashboard')}><span className="brand-mark">⌂</span><span><strong>Hawthorne</strong><small>Library</small></span></button>
        <div className="sidebar-label">Your reading room</div>
        <nav aria-label="Main navigation">{nav.map(([key, icon, label]) => <button key={key} className={`nav-item${section === key ? ' active' : ''}`} onClick={() => goTo(key)}><span className="nav-icon">{icon}</span>{label}{key === 'fines' && lossCharges.some((charge) => charge.memberEmail === user?.email && charge.status === 'Outstanding') && <span className="nav-dot" />}</button>)}</nav>
        <div className="sidebar-bottom"><div className="library-hours"><span className="open-dot" />Open today until 8 pm</div><button className="nav-item logout-link" onClick={() => setModal({ type: 'logout' })}><span className="nav-icon">↪</span>Log out</button></div>
      </aside>
      <main className="main-content">
        <header className="topbar"><div className="mobile-brand"><span className="brand-mark">⌂</span>Hawthorne Library</div><div className="spine-row compact-spines" aria-hidden="true">{['#7a2a2f', '#a9812f', '#315d4d', '#374c6a', '#8b5a3c', '#243c35'].map((color, index) => <span key={index} style={{ '--spine': color }} />)}</div><div className="topbar-actions"><button className="theme-toggle" onClick={() => { setDark((value) => !value); notify(dark ? 'Light reading mode enabled.' : 'Dark reading mode enabled.') }} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}>{dark ? '☼' : '☾'}</button><div className="account-chip"><span className="mini-avatar">{user?.photoURL ? <img src={user.photoURL} alt="" /> : initials(name)}</span><span><strong>{name}</strong><small>{role}</small></span></div><button className="top-logout" onClick={() => setModal({ type: 'logout' })}>Log out</button></div></header>
        <div className="page-content">{heading()}{renderContent()}<footer className="content-footer"><span>Hawthorne Library</span><span>Keep turning pages. · {user?.email}</span></footer></div>
      </main>
      {modal?.type === 'logout' && <Modal title="Leave the reading room?" onCancel={() => setModal(null)} onConfirm={logoutNow} confirmLabel="Log out" destructive busy={busy === 'logout'}><p>You’ll need to sign in again to continue.</p></Modal>}
      {modal?.type === 'cancel-borrow' && <Modal title="Cancel this borrow request?" onCancel={() => setModal(null)} onConfirm={confirmCancelBorrowRequest} confirmLabel="Cancel request" destructive busy={busy === 'cancel-borrow'}><p>The QR will stop working, and you’ll need to select the book again to request it.</p></Modal>}
      {modal?.type === 'add-user' && <Modal title="Add a library member" onCancel={() => setModal(null)} onConfirm={() => document.getElementById('add-user-form').requestSubmit()} confirmLabel="Add member"><form id="add-user-form" className="modal-form" onSubmit={(event) => { try { addUser(event) } catch (error) { event.preventDefault(); notify(error.message, 'error') } }}><label>Full name<input name="name" required /></label><label>Gmail address<input name="email" type="email" pattern=".+@gmail\\.com" required /></label><label>Role<select name="role"><option>Student</option><option>Faculty</option></select></label><p className="subtle-copy">A permanent library ID will be generated. An admin service is required to send a secure invitation.</p></form></Modal>}
      {modal?.type === 'add-book' && <Modal title="Add a book to the shelves" onCancel={() => setModal(null)} onConfirm={() => document.getElementById('add-book-form').requestSubmit()} confirmLabel="Add book" busy={busy === 'add-book'}><form id="add-book-form" className="modal-form" onSubmit={(event) => addBook(event)}><label>Title<input name="title" required /></label><label>Author<input name="author" required /></label><label>Category<input name="category" required /></label><label>Copies<input name="copies" type="number" min="1" defaultValue="1" required /></label><label>Shelf location<input name="shelfLocation" /></label></form></Modal>}
      {modal?.type === 'borrow-request' && <Modal title="Confirm your borrow request?" onCancel={() => setModal(null)} onConfirm={confirmBorrowRequest} confirmLabel="Confirm request" busy={busy === 'borrow-request'}><p><strong>{modal.book.title}</strong> by {modal.book.author}</p><p>Borrowing is free. After confirming, you’ll receive a private checkout QR valid for five minutes. A faculty member must scan and approve it before the book is checked out.</p></Modal>}
      {modal?.type === 'approve-borrow' && <Modal title="Approve and record this loan?" onCancel={() => { setModal(null); setScannedBorrowRequest(null) }} onConfirm={confirmScannedBorrow} confirmLabel="Approve and record loan" busy={busy === 'approve-borrow'}><p>Student: <strong>{modal.request.studentName}</strong></p><p>Library ID: {modal.request.studentUserId || 'Not provided'}</p><p>Book: <strong>{modal.request.bookTitle}</strong></p><p>Due date: {new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toLocaleDateString()}</p><p>Borrowing is free. Confirming creates the loan transaction and updates the available copy count.</p></Modal>}
      {modal?.type === 'circulation' && <Modal title={modal.action} onCancel={() => setModal(null)} onConfirm={() => document.getElementById('circulation-form').requestSubmit()} confirmLabel={modal.action === 'Return Book' ? 'Confirm return' : modal.action.includes('Report book lost') ? 'Record lost book' : 'Confirm'} destructive={modal.action.includes('Override') || modal.action.includes('Waive') || modal.action.includes('Report book lost')}><form id="circulation-form" className="modal-form" onSubmit={submitCirculation}><p>Member: <strong>{selectedMember?.name || 'Library member'}</strong></p><label>Book<select name="book">{(modal.action.includes('lost-book charge') ? lossCharges.filter((charge) => charge.memberEmail === selectedMember?.email && charge.status === 'Outstanding') : modal.action.includes('Return') || modal.action.includes('Renew') || modal.action.includes('Report book lost') ? books : bookList).map((book) => <option key={book.id || book.title}>{book.book || book.title}</option>)}</select></label>{modal.action.includes('Borrow') && <p className="subtle-copy">Borrowing is free. The due date is set automatically according to the library loan period.</p>}{modal.action.includes('Return') && <p className="subtle-copy">Returning a book is free, even if it is overdue. Only a book reported lost can receive a replacement charge.</p>}{modal.action.includes('Report book lost') && <><label>Replacement charge ($)<input name="replacementCost" type="number" min="0.01" step="0.01" required /></label><label>Reason (required)<textarea name="reason" minLength="4" required placeholder="Explain why this book is being marked lost" /></label></>}{modal.action.includes('Renew') && <p className="subtle-copy">Overdue items and items at the renewal limit cannot be renewed. No late fee applies.</p>}{(modal.action.includes('Override') || modal.action.includes('Waive')) && <label>Reason (required)<textarea name="reason" minLength="4" required placeholder="Enter the reason for this action" /></label>}</form></Modal>}
      {modal?.type === 'settings' && <Modal title="Save library settings?" onCancel={() => setModal(null)} onConfirm={() => { setModal(null); notify('Settings saved for this session. Connect the admin service to persist changes.') }}><p>Changes may affect existing loans and future borrowing rules.</p></Modal>}
      {modal?.type === 'defaults' && <Modal title="Restore default settings?" onCancel={() => setModal(null)} onConfirm={() => { setModal(null); notify('Default values restored for this session.') }} destructive><p>This will replace the current circulation preferences.</p></Modal>}
      {fullQr && activeBorrowRequest?.status === 'pending' && qrSeconds > 0 && <div className="qr-fullscreen" role="dialog" aria-modal="true" aria-label="Fullscreen borrow request QR"><button className="qr-fullscreen-close" onClick={() => setFullQr(false)}>Close ×</button><span className="eyebrow">Hawthorne Library · checkout card</span><div className="qr-placeholder"><QRCodeSVG value={activeBorrowRequest.token} size={360} level="M" marginSize={0} aria-label="Short-lived borrow request QR code" /></div><p>Expires in {qrSeconds} seconds.</p></div>}
    </div>
  )
}
