/**
 * DebateCo - Firebase Client SDK Initialization
 * Handles Google Auth, Firestore real-time listeners, and token retrieval.
 *
 * Robust Design:
 * - If Firebase config environment variables are provided (production / configured GCP),
 *   initializes real Firebase Auth & Firestore.
 * - If config is not yet supplied (local dev / zero-config demo), provides seamless
 *   fallbacks so the application runs without errors.
 */

let auth = null;
let db = null;
let isFirebaseReady = false;

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

let googleProvider = null;
let firebaseModules = null;

async function loadFirebaseModules() {
  if (firebaseModules) return firebaseModules;
  if (!firebaseConfig.apiKey) return null;

  try {
    const [appMod, authMod, firestoreMod] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js'),
      import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js')
    ]);

    const app = appMod.initializeApp(firebaseConfig);
    auth = authMod.getAuth(app);
    db = firestoreMod.getFirestore(app);
    googleProvider = new authMod.GoogleAuthProvider();
    googleProvider.setCustomParameters({ prompt: 'select_account' });

    firebaseModules = { appMod, authMod, firestoreMod };
    isFirebaseReady = true;
    console.log('✓ Firebase Client SDK initialized with Project ID:', firebaseConfig.projectId);
    return firebaseModules;
  } catch (err) {
    console.warn('Firebase SDK dynamic import failed or invalid config:', err.message);
    isFirebaseReady = false;
    return null;
  }
}

// Initial probe attempt
loadFirebaseModules().catch(() => {});

// ──────────────────────────────────────────────────────────────────────────────
// Auth Helpers
// ──────────────────────────────────────────────────────────────────────────────

async function signInWithGoogle() {
  const mods = await loadFirebaseModules();
  if (mods && auth && googleProvider) {
    const result = await mods.authMod.signInWithPopup(auth, googleProvider);
    return {
      uid: result.user.uid,
      displayName: result.user.displayName || result.user.email?.split('@')[0] || 'User',
      email: result.user.email,
      photoURL: result.user.photoURL,
    };
  }
  throw new Error('Google Sign-In is unavailable. Please verify Firebase client credentials.');
}

async function signOutUser() {
  const mods = await loadFirebaseModules();
  if (mods && auth) {
    await mods.authMod.signOut(auth);
  }
}

async function getIdToken() {
  try {
    if (auth && auth.currentUser) {
      return await auth.currentUser.getIdToken(false);
    }
  } catch (err) {
    console.warn('Could not retrieve Firebase token, using demo token:', err.message);
  }
  return 'demo_token';
}

function onAuthChange(callback) {
  loadFirebaseModules().then(mods => {
    if (mods && auth) {
      mods.authMod.onAuthStateChanged(auth, (user) => {
        if (user) {
          callback({
            uid: user.uid,
            displayName: user.displayName || user.email?.split('@')[0] || 'User',
            email: user.email,
            photoURL: user.photoURL,
          });
        } else {
          callback(null);
        }
      });
    } else if (!firebaseConfig.apiKey && import.meta.env.DEV) {
      // Zero-config local development: matches the server's in-memory mock user.
      callback({ uid: 'user_moderator_alex', displayName: 'Alex Morgan (Demo)', email: 'alex.morgan@debateco.ai', photoURL: null });
    } else {
      callback(null);
    }
  }).catch(() => callback(null));
  return () => {};
}

// ──────────────────────────────────────────────────────────────────────────────
// Firestore Real-time Listeners
// ──────────────────────────────────────────────────────────────────────────────

function listenToSession(sessionId, callback) {
  if (!isFirebaseReady || !db) return () => {};
  try {
    const { doc, onSnapshot } = firebaseModules.firestoreMod;
    return onSnapshot(doc(db, 'sessions', sessionId), (snap) => {
      if (snap.exists()) callback({ id: snap.id, ...snap.data() });
    });
  } catch (e) {
    return () => {};
  }
}

function listenToTurns(sessionId, callback) {
  if (!isFirebaseReady || !db) return () => {};
  try {
    const { collection, query, orderBy, onSnapshot } = firebaseModules.firestoreMod;
    const turnsRef = collection(db, 'sessions', sessionId, 'turns');
    const q = query(turnsRef, orderBy('roundNumber'));
    return onSnapshot(q, (snap) => {
      const turns = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      callback(turns);
    });
  } catch (e) {
    return () => {};
  }
}

function listenToReport(sessionId, callback) {
  if (!isFirebaseReady || !db) return () => {};
  try {
    const { doc, onSnapshot } = firebaseModules.firestoreMod;
    const reportRef = doc(db, 'sessions', sessionId, 'report', 'adjudication');
    return onSnapshot(reportRef, (snap) => {
      if (snap.exists()) callback(snap.data());
    });
  } catch (e) {
    return () => {};
  }
}

function listenToInterventions(sessionId, callback) {
  if (!isFirebaseReady || !db) return () => {};
  try {
    const { collection, query, orderBy, limit, onSnapshot } = firebaseModules.firestoreMod;
    const poiRef = collection(db, 'sessions', sessionId, 'interventions');
    const q = query(poiRef, orderBy('createdAt'), limit(50));
    return onSnapshot(q, (snap) => {
      const interventions = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      callback(interventions);
    });
  } catch (e) {
    return () => {};
  }
}

export {
  auth,
  db,
  isFirebaseReady,
  signInWithGoogle,
  signOutUser,
  getIdToken,
  onAuthChange,
  listenToSession,
  listenToTurns,
  listenToReport,
  listenToInterventions,
};
