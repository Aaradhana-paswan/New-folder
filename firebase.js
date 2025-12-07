// firebase.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/9.22.2/firebase-app.js";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  sendPasswordResetEmail,
  signInAnonymously,
  setPersistence,
  browserSessionPersistence
} from "https://www.gstatic.com/firebasejs/9.22.2/firebase-auth.js";

import {
  getDatabase,
  ref,
  push,
  set,
  onChildAdded,
  onValue,
  query,
  orderByChild,
  limitToLast,
  remove
} from "https://www.gstatic.com/firebasejs/9.22.2/firebase-database.js";

import {
  getStorage,
  ref as sref,
  uploadBytes,
  getDownloadURL
} from "https://www.gstatic.com/firebasejs/9.22.2/firebase-storage.js";

// ---------- Firebase config ----------
const firebaseConfig = {
  apiKey: "AIzaSyCzDedDDrJDitSJXUEpJQ4ujn__8EoH53o",
  authDomain: "ai-chatbot-175e4.firebaseapp.com",
  projectId: "ai-chatbot-175e4",
  storageBucket: "ai-chatbot-175e4.appspot.com",
  messagingSenderId: "226211308666",
  appId: "1:226211308666:web:c8819c34e29583d16247c3",
  databaseURL: "https://ai-chatbot-175e4-default-rtdb.firebaseio.com"
};
// --------------------------------------

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);
export const storage = getStorage(app);

/* Ensure SESSION persistence */
async function ensureSessionPersistence() {
  try {
    await setPersistence(auth, browserSessionPersistence);
  } catch (e) {
    console.error("Persistence error:", e);
  }
}

/* -------- AUTH HELPERS ---------- */

export async function createUser(displayName, email, password) {
  await ensureSessionPersistence();

  const cred = await createUserWithEmailAndPassword(auth, email, password);

  if (displayName) {
    await updateProfile(cred.user, { displayName });
    await cred.user.reload();     // IMPORTANT FIX
  }

  await set(ref(db, `users/${cred.user.uid}`), {
    displayName: displayName || "User",
    email,
    online: true,
    lastSeen: Date.now(),
    memory: { joined: Date.now() }
  });

  return cred.user;
}

export async function signInUser(email, password) {
  await ensureSessionPersistence();
  const cred = await signInWithEmailAndPassword(auth, email, password);

  await cred.user.reload();   // FIX for displayName

  await set(ref(db, `users/${cred.user.uid}/online`), true);
  await set(ref(db, `users/${cred.user.uid}/lastSeen`), Date.now());
  return cred.user;
}

export async function signOutUser() {
  const u = auth.currentUser;
  if (u) {
    await set(ref(db, `users/${u.uid}/online`), false);
    await set(ref(db, `users/${u.uid}/lastSeen`), Date.now());
  }
  await signOut(auth);
}

export function resetPassword(email) {
  return sendPasswordResetEmail(auth, email);
}

export async function guestSignIn() {
  await ensureSessionPersistence();
  const cred = await signInAnonymously(auth);
  const u = cred.user;

  await set(ref(db, `users/${u.uid}`), {
    displayName: "Guest",
    email: "",
    online: true,
    lastSeen: Date.now()
  });

  return u;
}

/* -------- PRIVATE CHAT HELPERS ---------- */

export function pushPrivateMessage(uid, payload) {
  return push(ref(db, `privateMessages/${uid}/messages`), payload);
}

export function listenPrivateMessages(uid, cb) {
  const q = query(
    ref(db, `privateMessages/${uid}/messages`),
    orderByChild("ts"),
    limitToLast(300)
  );
  return onChildAdded(q, (snap) => cb(snap.key, snap.val()));
}

export function setTyping(uid, value) {
  return set(ref(db, `privateMessages/${uid}/typing`), value);
}

export function listenTyping(uid, cb) {
  return onValue(ref(db, `privateMessages/${uid}/typing`), (snap) => cb(snap.val()));
}

export async function uploadFile(path, file) {
  const r = sref(storage, path);
  await uploadBytes(r, file);
  return await getDownloadURL(r);
}

export async function clearConversation(uid) {
  return remove(ref(db, `privateMessages/${uid}/messages`));
}
