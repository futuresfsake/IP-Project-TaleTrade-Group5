/* eslint-env node */
/**
 * One-time move: older app versions saved genres, My Books and the wishlist under the lowercase
 * `users/{uid}`. The app now reads `Users/{uid}`. This copies them across without overwriting
 * anything already there, and leaves the old data in place. Safe to run again.
 *
 * Usage (a dry run that only counts, then the real copy):
 *   GOOGLE_APPLICATION_CREDENTIALS=/path/to/serviceAccount.json node scripts/moveLowercaseUsers.js
 *   ... node scripts/moveLowercaseUsers.js --apply
 *   (PowerShell: $env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\path\serviceAccount.json')
 */
const SUBCOLLECTIONS = ['myBooks', 'wishlist'];
const WRITES_PER_BATCH = 400;

/**
 * Plans the writes for one reader: genres when Users/{uid} has none, and each book that is not
 * already under Users/{uid}. Returns a list of { ref, data, merge }.
 */
const planReader = async (db, oldRef) => {
  const uid = oldRef.id;
  const newRef = db.collection('Users').doc(uid);
  const writes = [];

  const [oldProfile, newProfile] = await Promise.all([oldRef.get(), newRef.get()]);
  const genres = oldProfile.exists ? oldProfile.data().genres : undefined;
  const hasGenres = newProfile.exists && Array.isArray(newProfile.data().genres) && newProfile.data().genres.length > 0;
  if (Array.isArray(genres) && genres.length > 0 && !hasGenres) {
    writes.push({ ref: newRef, data: { genres }, merge: true });
  }

  for (const name of SUBCOLLECTIONS) {
    const [oldBooks, newBooks] = await Promise.all([
      oldRef.collection(name).get(),
      newRef.collection(name).get(),
    ]);
    const present = new Set(newBooks.docs.map(d => d.id));
    oldBooks.docs
      .filter(d => !present.has(d.id))
      .forEach(d => writes.push({ ref: newRef.collection(name).doc(d.id), data: d.data(), merge: false }));
  }
  return writes;
};

const moveLowercaseUsers = async ({ db, apply }) => {
  // listDocuments also returns parents that hold only subcollections (no document of their own).
  const readers = await db.collection('users').listDocuments();
  const writes = [];
  for (const ref of readers) writes.push(...(await planReader(db, ref)));

  if (apply) {
    for (let i = 0; i < writes.length; i += WRITES_PER_BATCH) {
      const batch = db.batch();
      writes.slice(i, i + WRITES_PER_BATCH).forEach(({ ref, data, merge }) =>
        merge ? batch.set(ref, data, { merge: true }) : batch.set(ref, data),
      );
      await batch.commit();
    }
  }
  return { readers: readers.length, pending: writes.length, copied: apply ? writes.length : 0 };
};

const main = async () => {
  if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    console.error('Set GOOGLE_APPLICATION_CREDENTIALS to the path of a service account JSON (outside the repo).');
    process.exit(1);
  }
  const { initializeApp, applicationDefault } = require('firebase-admin/app');
  const { getFirestore } = require('firebase-admin/firestore');
  initializeApp({ credential: applicationDefault() });

  const apply = process.argv.includes('--apply');
  const result = await moveLowercaseUsers({ db: getFirestore(), apply });
  console.log(`${result.readers} reader(s) under users/. ${result.pending} item(s) to copy into Users/.`);
  console.log(apply ? `Copied ${result.copied}.` : 'Dry run: nothing changed. Add --apply to copy them.');
};

if (require.main === module) {
  main().catch(err => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { moveLowercaseUsers };
