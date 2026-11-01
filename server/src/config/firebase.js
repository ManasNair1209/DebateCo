/**
 * DebateCo - Firebase Admin & Data Storage Adapter
 *
 * Supports two modes:
 * 1. Production / Live GCP: When FIREBASE_PROJECT_ID and credentials are set,
 *    uses real Firebase Admin SDK and Cloud Firestore.
 * 2. Local / Zero-Config Dev: When credentials are not yet configured,
 *    transparently provides an in-memory document store so the server
 *    never crashes, allowing full local testing before deploying to GCP.
 */
const admin = require('firebase-admin');

let firebaseApp = null;
let isMockMode = false;
let loggedMockNotice = false;

// ──────────────────────────────────────────────────────────────────────────────
// In-Memory Document Store (for Zero-Config Local Dev & Testing)
// ──────────────────────────────────────────────────────────────────────────────
class InMemoryDocRef {
  constructor(store, path) {
    this.store = store;
    this.path = path;
  }

  get id() {
    const parts = this.path.split('/');
    return parts[parts.length - 1];
  }

  async get() {
    const data = this.store.get(this.path);
    return {
      id: this.id,
      exists: data !== undefined,
      data: () => {
        if (!data) return undefined;
        const copy = JSON.parse(JSON.stringify(data));
        // Add toDate compatibility
        for (const [k, v] of Object.entries(copy)) {
          if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) {
            copy[k] = { toDate: () => new Date(v), toISOString: () => v };
          }
        }
        return copy;
      },
    };
  }

  async set(data) {
    const processed = this._processData(data);
    this.store.set(this.path, processed);
    return this;
  }

  async update(patch) {
    const existing = this.store.get(this.path) || {};
    const processed = this._processData(patch, existing);
    this.store.set(this.path, { ...existing, ...processed });
    return this;
  }

  _processData(data, existing = {}) {
    const res = {};
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === 'object' && (v._methodName === 'serverTimestamp' || v.constructor?.name?.includes('Timestamp'))) {
        res[k] = new Date().toISOString();
      } else if (v && typeof v === 'object' && (v._methodName === 'increment' || v.constructor?.name?.includes('Increment'))) {
        res[k] = (Number(existing[k]) || 0) + (v.operand || 1);
      } else if (v instanceof Date) {
        res[k] = v.toISOString();
      } else {
        res[k] = v;
      }
    }
    return res;
  }

  async delete() {
    this.store.delete(this.path);
    return this;
  }

  collection(subColName) {
    return new InMemoryCollectionRef(this.store, `${this.path}/${subColName}`);
  }
}

class InMemoryCollectionRef {
  constructor(store, basePath) {
    this.store = store;
    this.basePath = basePath;
    this.filters = [];
    this._orderField = null;
    this._orderDir = 'asc';
    this._limit = null;
  }

  doc(id) {
    const docId = id || `doc_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    return new InMemoryDocRef(this.store, `${this.basePath}/${docId}`);
  }

  where(field, op, value) {
    const clone = this._clone();
    clone.filters.push({ field, op, value });
    return clone;
  }

  orderBy(field, dir = 'asc') {
    const clone = this._clone();
    clone._orderField = field;
    clone._orderDir = dir;
    return clone;
  }

  limit(count) {
    const clone = this._clone();
    clone._limit = count;
    return clone;
  }

  _clone() {
    const c = new InMemoryCollectionRef(this.store, this.basePath);
    c.filters = [...this.filters];
    c._orderField = this._orderField;
    c._orderDir = this._orderDir;
    c._limit = this._limit;
    return c;
  }

  async add(data) {
    const id = `doc_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    const docRef = this.doc(id);
    await docRef.set(data);
    return docRef;
  }

  async get() {
    const prefix = `${this.basePath}/`;
    let docs = [];

    for (const [key, val] of this.store.entries()) {
      if (key.startsWith(prefix)) {
        const rest = key.slice(prefix.length);
        if (!rest.includes('/')) {
          docs.push({
            id: rest,
            ref: new InMemoryDocRef(this.store, key),
            data: () => JSON.parse(JSON.stringify(val)),
          });
        }
      }
    }

    // Apply where filters
    for (const f of this.filters) {
      docs = docs.filter(d => {
        const val = d.data()[f.field];
        if (f.op === '==') return val === f.value;
        if (f.op === '!=') return val !== f.value;
        if (f.op === '>') return val > f.value;
        if (f.op === '>=') return val >= f.value;
        if (f.op === '<') return val < f.value;
        if (f.op === '<=') return val <= f.value;
        return true;
      });
    }

    // Apply ordering
    if (this._orderField) {
      docs.sort((a, b) => {
        const valA = a.data()[this._orderField];
        const valB = b.data()[this._orderField];
        if (valA < valB) return this._orderDir === 'desc' ? 1 : -1;
        if (valA > valB) return this._orderDir === 'desc' ? -1 : 1;
        return 0;
      });
    }

    if (this._limit) {
      docs = docs.slice(0, this._limit);
    }

    return {
      docs,
      size: docs.length,
      empty: docs.length === 0,
    };
  }
}

class InMemoryDb {
  constructor() {
    this.store = new Map();
  }

  collection(name) {
    return new InMemoryCollectionRef(this.store, name);
  }

  batch() {
    const ops = [];
    return {
      set: (docRef, data) => ops.push(() => docRef.set(data)),
      update: (docRef, patch) => ops.push(() => docRef.update(patch)),
      delete: (docRef) => ops.push(() => docRef.delete()),
      commit: async () => {
        for (const op of ops) await op();
      },
    };
  }
}

const inMemoryDbInstance = new InMemoryDb();

// ──────────────────────────────────────────────────────────────────────────────
// Initialization
// ──────────────────────────────────────────────────────────────────────────────
function getFirebaseApp() {
  if (firebaseApp) return firebaseApp;

  const hasCredentials =
    process.env.FIREBASE_PROJECT_ID &&
    process.env.FIREBASE_CLIENT_EMAIL &&
    process.env.FIREBASE_PRIVATE_KEY;

  if (hasCredentials) {
    try {
      const serviceAccount = {
        type: 'service_account',
        project_id: process.env.FIREBASE_PROJECT_ID,
        private_key: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
        client_email: process.env.FIREBASE_CLIENT_EMAIL,
      };

      firebaseApp = admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: process.env.FIREBASE_PROJECT_ID,
      });

      console.log(`✓ Firebase Admin initialized (GCP Project: ${process.env.FIREBASE_PROJECT_ID})`);
      isMockMode = false;
      return firebaseApp;
    } catch (err) {
      if (process.env.NODE_ENV === 'production') {
        throw new Error(`Firebase credentials error in production: ${err.message}`);
      }
      console.warn(`⚠️ Firebase credentials error: ${err.message}. Falling back to In-Memory Local Store.`);
      isMockMode = true;
      return null;
    }
  } else {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Firebase credentials (FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY) are required in production.');
    }
    if (!loggedMockNotice) {
      loggedMockNotice = true;
      console.log('ℹ️ No FIREBASE_PROJECT_ID configured. Running in Local Dev Mode (In-Memory Store active).');
    }
    isMockMode = true;
    return null;
  }
}

function getDb() {
  getFirebaseApp();
  if (!isMockMode && firebaseApp) {
    return admin.firestore();
  }
  return inMemoryDbInstance;
}

function getAuth() {
  getFirebaseApp();
  if (!isMockMode && firebaseApp) {
    return admin.auth();
  }
  return null;
}

function isRunningInMockMode() {
  getFirebaseApp();
  return isMockMode;
}

module.exports = { getFirebaseApp, getDb, getAuth, isRunningInMockMode };
