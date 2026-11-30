/* eslint-env node */
/**
 * Production entry point. Requires Firebase Admin credentials (GOOGLE_APPLICATION_CREDENTIALS,
 * or default credentials on Cloud Run / GCE). See server/README.md.
 */
const path = require('path');
const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { createApp } = require('./app');
const { createFirestoreStore } = require('./store/firestoreStore');
const { createGoogleBooksProvider } = require('./bookProvider');
const { createMapTilerProvider } = require('./placeProvider');
const { createFcmPusher } = require('./pushProvider');
const { createFirebaseAccounts } = require('./admin/accounts');

// Local settings such as the dashboard sign-in. Variables already set in the shell win.
try {
  process.loadEnvFile(path.join(__dirname, '..', '.env'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

initializeApp({ credential: applicationDefault() });

const app = createApp({
  store: createFirestoreStore(),
  bookProvider: createGoogleBooksProvider({ apiKey: process.env.GOOGLE_BOOKS_API_KEY }),
  placeProvider: createMapTilerProvider({ apiKey: process.env.MAPTILER_API_KEY }),
  // The second argument also rejects suspended accounts and revoked sessions.
  verifyToken: token => getAuth().verifyIdToken(token, true),
  accounts: createFirebaseAccounts(),
  adminLogin: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD },
  pusher: createFcmPusher(),
  trustProxy: Number(process.env.TRUST_PROXY) || 0,
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => console.log(`TaleTrade API listening on :${port}`));
