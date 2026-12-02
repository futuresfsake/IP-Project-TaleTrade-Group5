/* eslint-env node */
/**
 * One-time cleanup: moves email and birthday out of the public Users/{uid} profiles into the
 * owner-only Users/{uid}/private/account. Safe to run again.
 *
 * Usage (a dry run that only counts, then the real move):
 *   GOOGLE_APPLICATION_CREDENTIALS=/path/to/serviceAccount.json node scripts/movePrivateUserFields.js
 *   ... node scripts/movePrivateUserFields.js --apply
 *   (PowerShell: $env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\path\serviceAccount.json')
 */
const PRIVATE_FIELDS = ['email', 'birthday'];
// Each profile takes two writes and a Firestore batch takes at most 500.
const PROFILES_PER_BATCH = 200;

/** The private values a profile still holds, or null when it holds none. */
const privateFieldsOf = profile => {
  const found = PRIVATE_FIELDS.filter(field => profile[field] !== undefined);
  return found.length > 0 ? Object.fromEntries(found.map(field => [field, profile[field]])) : null;
};

const movePrivateFields = async ({ db, deleteField, apply }) => {
  const snapshot = await db.collection('Users').get();
  const pending = snapshot.docs
    .map(d => ({ ref: d.ref, values: privateFieldsOf(d.data()) }))
    .filter(p => p.values);
  if (!apply) return { total: snapshot.docs.length, pending: pending.length, moved: 0 };

  for (let i = 0; i < pending.length; i += PROFILES_PER_BATCH) {
    // The copy and the removal commit together, so nothing is lost if this is interrupted.
    const batch = db.batch();
    pending.slice(i, i + PROFILES_PER_BATCH).forEach(({ ref, values }) => {
      batch.set(ref.collection('private').doc('account'), values, { merge: true });
      batch.update(ref, Object.fromEntries(Object.keys(values).map(field => [field, deleteField()])));
    });
    await batch.commit();
  }
  return { total: snapshot.docs.length, pending: pending.length, moved: pending.length };
};

const main = async () => {
  if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    console.error('Set GOOGLE_APPLICATION_CREDENTIALS to the path of a service account JSON (outside the repo).');
    process.exit(1);
  }
  const { initializeApp, applicationDefault } = require('firebase-admin/app');
  const { getFirestore, FieldValue } = require('firebase-admin/firestore');
  initializeApp({ credential: applicationDefault() });

  const apply = process.argv.includes('--apply');
  const result = await movePrivateFields({ db: getFirestore(), deleteField: () => FieldValue.delete(), apply });
  console.log(`${result.pending} of ${result.total} profile(s) hold private fields.`);
  console.log(apply ? `Moved ${result.moved}.` : 'Dry run: nothing changed. Add --apply to move them.');
};

if (require.main === module) {
  main().catch(err => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { privateFieldsOf, movePrivateFields };
