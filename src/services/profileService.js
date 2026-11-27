import { doc, updateDoc } from 'firebase/firestore'
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage'
import { db, storage } from './firebase'

const MAX_PHOTO_SIZE = 5 * 1024 * 1024
const MAX_PHOTO_DIMENSION = 512
const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export function validateProfilePhoto(file) {
  if (!file) return
  if (!ALLOWED_PHOTO_TYPES.includes(file.type)) {
    throw new Error('Choose a JPG, PNG, or WebP image.')
  }
  if (file.size > MAX_PHOTO_SIZE) {
    throw new Error('Choose an image smaller than 5 MB.')
  }
}

async function optimizeProfilePhoto(photo) {
  const image = await createImageBitmap(photo)
  try {
    const scale = Math.min(1, MAX_PHOTO_DIMENSION / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Your browser could not prepare the picture. Try another image.')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.82))
    if (!blob) throw new Error('The selected picture could not be optimized. Try another image.')
    return new File([blob], 'profile-picture.webp', { type: blob.type || 'image/webp' })
  } finally {
    image.close()
  }
}

export async function saveStudentProfile(user, { name, photo, onPhotoProgress }) {
  if (!user?.uid || !user?.profileId || user.role !== 'student') {
    throw new Error('Only students can edit their own profile.')
  }

  const cleanName = name.trim()
  if (!cleanName) throw new Error('Enter your name.')
  if (cleanName.length > 100) throw new Error('Your name must be 100 characters or fewer.')
  validateProfilePhoto(photo)

  const updates = { name: cleanName }
  if (photo) {
    onPhotoProgress?.('preparing', 0)
    const optimizedPhoto = await optimizeProfilePhoto(photo)
    const photoRef = ref(storage, `profilePictures/${user.uid}/avatar`)
    const uploadTask = uploadBytesResumable(photoRef, optimizedPhoto, { contentType: optimizedPhoto.type })
    await new Promise((resolve, reject) => {
      uploadTask.on('state_changed', (snapshot) => {
        const progress = snapshot.totalBytes
          ? Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
          : 0
        onPhotoProgress?.('uploading', progress)
      }, reject, resolve)
    })
    updates.photoURL = await getDownloadURL(photoRef)
  }

  onPhotoProgress?.('saving', 100)
  await updateDoc(doc(db, 'users', user.profileId), updates)
  return updates
}
