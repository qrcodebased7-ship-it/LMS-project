import { sendPasswordResetEmail, signInWithEmailAndPassword, signOut } from 'firebase/auth'
import { collection, getDocs, limit, query, where } from 'firebase/firestore'
import { auth, db } from './firebase'

const USERS_COLLECTION = 'users'

export async function getLibraryProfile(firebaseUser) {
  const email = firebaseUser.email?.trim().toLowerCase()
  if (!email) throw new Error('This Firebase account does not have an email address.')

  const userQuery = query(
    collection(db, USERS_COLLECTION),
    where('email', '==', email),
    limit(2),
  )
  const snapshot = await getDocs(userQuery)
  if (snapshot.empty) {
    throw new Error('No library account was found for this Gmail address. Contact the library.')
  }
  if (snapshot.size > 1) {
    throw new Error('More than one library account uses this Gmail address. Contact the library.')
  }

  const userDocument = snapshot.docs[0]
  const data = userDocument.data()
  const role = typeof data.role === 'string' ? data.role.trim().toLowerCase() : ''
  if (!['student', 'faculty', 'admin'].includes(role)) {
    throw new Error('Your library account is missing a valid role. Contact the library.')
  }
  if (data.active === false || ['inactive', 'deactivated'].includes(String(data.active).toLowerCase())) {
    throw new Error('Account deactivated, contact the library.')
  }

  return {
    email,
    uid: firebaseUser.uid,
    profileId: userDocument.id,
    role,
    name: typeof data.name === 'string' ? data.name : firebaseUser.displayName || '',
    userId: typeof data.userId === 'string' ? data.userId : '',
    photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
  }
}

export async function loginWithEmail(email, password) {
  const normalizedEmail = email.trim().toLowerCase()
  if (!/^[^\s@]+@gmail\.com$/i.test(normalizedEmail)) {
    throw new Error('Enter a valid Gmail address ending in @gmail.com.')
  }
  if (!password) throw new Error('Enter your password.')
  const credential = await signInWithEmailAndPassword(auth, normalizedEmail, password)
  try {
    const profile = await getLibraryProfile(credential.user)
    return profile.role
  } catch (error) {
    await signOut(auth)
    throw error
  }
}

export async function requestPasswordReset(email) {
  const normalizedEmail = email.trim().toLowerCase()
  if (!/^[^\s@]+@gmail\.com$/i.test(normalizedEmail)) {
    throw new Error('Enter a valid Gmail address ending in @gmail.com.')
  }
  await sendPasswordResetEmail(auth, normalizedEmail)
}

export async function logout() {
  await signOut(auth)
}