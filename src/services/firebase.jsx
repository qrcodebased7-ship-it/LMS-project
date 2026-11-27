// Import the functions you need from the SDKs you need
import { getApp, getApps, initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'
import { getStorage } from 'firebase/storage'

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyD4nAirZOQUhO6ae7jdhkYLfqSGF10wQyw",
  authDomain: "lms-project-6d94f.firebaseapp.com",
  projectId: "lms-project-6d94f",
  storageBucket: "lms-project-6d94f.firebasestorage.app",
  messagingSenderId: "1066790301930",
  appId: "1:1066790301930:web:bea2607594f59edde12793"
};

// Initialize Firebase
const app = getApps().length ? getApp() : initializeApp(firebaseConfig)
export const auth = getAuth(app)
export const db = getFirestore(app)
export const storage = getStorage(app)