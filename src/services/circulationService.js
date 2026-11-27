import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore'
import { db } from './firebase'

const BOOKS = 'books'
const REQUESTS = 'borrowRequests'
const TRANSACTIONS = 'transactions'
const REQUEST_LIFETIME_MS = 5 * 60 * 1000
const LOAN_PERIOD_DAYS = 14

const starterBooks = [
  { id: 'a-field-guide-to-getting-lost', title: 'A Field Guide to Getting Lost', author: 'Rebecca Solnit', category: 'Essays', totalCopies: 3, availableCopies: 3, shelfLocation: 'A-12' },
  { id: 'the-overstory', title: 'The Overstory', author: 'Richard Powers', category: 'Fiction', totalCopies: 5, availableCopies: 5, shelfLocation: 'F-04' },
  { id: 'ways-of-seeing', title: 'Ways of Seeing', author: 'John Berger', category: 'Arts', totalCopies: 2, availableCopies: 2, shelfLocation: 'C-08' },
  { id: 'entangled-life', title: 'Entangled Life', author: 'Merlin Sheldrake', category: 'Nature', totalCopies: 4, availableCopies: 4, shelfLocation: 'N-03' },
  { id: 'braiding-sweetgrass', title: 'Braiding Sweetgrass', author: 'Robin Wall Kimmerer', category: 'Nature', totalCopies: 4, availableCopies: 4, shelfLocation: 'N-07' },
  { id: 'the-creative-act', title: 'The Creative Act', author: 'Rick Rubin', category: 'Arts', totalCopies: 3, availableCopies: 3, shelfLocation: 'C-11' },
  { id: 'the-dispossessed', title: 'The Dispossessed', author: 'Ursula K. Le Guin', category: 'Fiction', totalCopies: 3, availableCopies: 3, shelfLocation: 'F-09' },
  { id: 'the-art-of-noticing', title: 'The Art of Noticing', author: 'Rob Walker', category: 'Essays', totalCopies: 2, availableCopies: 2, shelfLocation: 'A-16' },
]

export function watchBooks(onBooks, onError) {
  return onSnapshot(collection(db, BOOKS), (snapshot) => {
    onBooks(snapshot.docs.map((bookDoc) => ({ id: bookDoc.id, ...bookDoc.data() })))
  }, onError)
}

export async function publishStarterCatalog() {
  const booksSnapshot = await getDocs(collection(db, BOOKS))
  if (!booksSnapshot.empty) return false

  const batch = writeBatch(db)
  for (const book of starterBooks) {
    const { id, ...data } = book
    batch.set(doc(db, BOOKS, id), { ...data, createdAt: serverTimestamp() })
  }
  await batch.commit()
  return true
}

export async function addCatalogBook(book) {
  const { copies, ...bookData } = book
  return addDoc(collection(db, BOOKS), {
    ...bookData,
    totalCopies: copies,
    availableCopies: copies,
    createdAt: serverTimestamp(),
  })
}

export async function createBorrowRequest(user, book) {
  if (!book.id) throw new Error('This catalog item is missing its library record.')
  const bookSnapshot = await getDoc(doc(db, BOOKS, book.id))
  if (!bookSnapshot.exists()) throw new Error('This book is no longer in the catalog.')
  if (Number(bookSnapshot.data().availableCopies) < 1) throw new Error('There are no available copies of this book.')

  const pendingRequestQuery = query(
    collection(db, REQUESTS),
    where('studentUid', '==', user.uid),
    limit(10),
  )
  const pendingRequests = await getDocs(pendingRequestQuery)
  if (pendingRequests.docs.some((requestDoc) => requestDoc.data().status === 'pending' && requestDoc.data().expiresAt > Date.now())) {
    throw new Error('You already have a pending checkout QR. Use it or wait for it to expire.')
  }

  const token = crypto.randomUUID()
  const expiresAt = Date.now() + REQUEST_LIFETIME_MS
  const requestRef = doc(collection(db, REQUESTS))
  await setDoc(requestRef, {
    studentUid: user.uid,
    studentEmail: user.email,
    studentName: user.name || '',
    studentUserId: user.userId || '',
    bookId: book.id,
    bookTitle: book.title,
    token,
    status: 'pending',
    expiresAt,
    createdAt: serverTimestamp(),
  })
  return { id: requestRef.id, token, bookTitle: book.title, expiresAt, status: 'pending' }
}

export async function findBorrowRequest(token) {
  const requestQuery = query(
    collection(db, REQUESTS),
    where('token', '==', token),
    limit(1),
  )
  const snapshot = await getDocs(requestQuery)
  if (snapshot.empty || snapshot.docs[0].data().status !== 'pending') {
    throw new Error('Invalid QR. It may have expired or already been used.')
  }
  const requestDoc = snapshot.docs[0]
  if (requestDoc.data().expiresAt <= Date.now()) {
    throw new Error('This checkout QR has expired. Ask the student to create a new request.')
  }
  return { id: requestDoc.id, ...requestDoc.data() }
}

export async function approveBorrowRequest(requestId, facultyUid) {
  const requestRef = doc(db, REQUESTS, requestId)
  const transactionRef = doc(collection(db, TRANSACTIONS))
  return runTransaction(db, async (firestoreTransaction) => {
    const requestSnapshot = await firestoreTransaction.get(requestRef)
    if (!requestSnapshot.exists()) throw new Error('The checkout request no longer exists.')
    const requestData = requestSnapshot.data()
    if (requestData.status !== 'pending') throw new Error('This checkout request has already been processed.')
    if (requestData.expiresAt <= Date.now()) throw new Error('This checkout QR has expired. Ask the student to create a new request.')

    const bookRef = doc(db, BOOKS, requestData.bookId)
    const bookSnapshot = await firestoreTransaction.get(bookRef)
    if (!bookSnapshot.exists()) throw new Error('This book is no longer in the catalog.')
    const bookData = bookSnapshot.data()
    const availableCopies = Number(bookData.availableCopies || 0)
    if (availableCopies < 1) throw new Error('No copies of this book are available now.')

    const dueAt = new Date(Date.now() + LOAN_PERIOD_DAYS * 24 * 60 * 60 * 1000)
    firestoreTransaction.update(bookRef, { availableCopies: availableCopies - 1 })
    firestoreTransaction.update(requestRef, {
      status: 'approved',
      approvedAt: serverTimestamp(),
      transactionId: transactionRef.id,
      dueAt,
    })
    firestoreTransaction.set(transactionRef, {
      action: 'borrow',
      studentUid: requestData.studentUid,
      studentEmail: requestData.studentEmail,
      studentName: requestData.studentName,
      studentUserId: requestData.studentUserId,
      bookId: requestData.bookId,
      bookTitle: requestData.bookTitle,
      requestId,
      actorUid: facultyUid,
      status: 'borrowed',
      borrowedAt: serverTimestamp(),
      dueAt,
    })

    return { transactionId: transactionRef.id, bookTitle: requestData.bookTitle, dueAt }
  })
}

export async function cancelBorrowRequest(requestId) {
  await updateDoc(doc(db, REQUESTS, requestId), { status: 'cancelled' })
}

export function watchBorrowRequest(requestId, onRequest, onError) {
  return onSnapshot(doc(db, REQUESTS, requestId), (snapshot) => {
    if (snapshot.exists()) onRequest({ id: snapshot.id, ...snapshot.data() })
  }, onError)
}

export function watchPendingBorrowRequest(uid, onRequest, onError) {
  const pendingRequestsQuery = query(
    collection(db, REQUESTS),
    where('studentUid', '==', uid),
    limit(10),
  )
  return onSnapshot(pendingRequestsQuery, (snapshot) => {
    const requestDoc = snapshot.docs
      .filter((item) => item.data().status === 'pending' && item.data().expiresAt > Date.now())
      .sort((first, second) => second.data().expiresAt - first.data().expiresAt)[0]
    onRequest(requestDoc ? { id: requestDoc.id, ...requestDoc.data() } : null)
  }, onError)
}

export function watchTransactions(role, uid, onTransactions, onError) {
  const transactionsQuery = role === 'student'
    ? query(collection(db, TRANSACTIONS), where('studentUid', '==', uid))
    : collection(db, TRANSACTIONS)
  return onSnapshot(transactionsQuery, (snapshot) => {
    const records = snapshot.docs.map((transactionDoc) => {
      const data = transactionDoc.data()
      const borrowedAt = data.borrowedAt?.toDate?.() || new Date()
      const dueAt = data.dueAt?.toDate?.() || data.dueAt || null
      return {
        id: transactionDoc.id,
        type: data.action === 'borrow' ? 'Borrow' : data.action,
        title: data.bookTitle,
        member: data.studentName,
        studentUid: data.studentUid,
        date: new Intl.DateTimeFormat('en', { month: 'short', day: '2-digit', year: 'numeric' }).format(borrowedAt),
        status: data.status === 'borrowed' && dueAt && new Date(dueAt) < new Date() ? 'Overdue' : data.status === 'borrowed' ? 'On time' : data.status,
        dueAt,
      }
    })
    records.sort((first, second) => second.date.localeCompare(first.date))
    onTransactions(records)
  }, onError)
}
