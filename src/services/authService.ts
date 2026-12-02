import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword } from '@react-native-firebase/auth';
import { getFirestore, doc, writeBatch, serverTimestamp } from '@react-native-firebase/firestore';

export const registerUser = async (email: string, password: string, username: string, birthday: string) => {
  try {
    const userCredential = await createUserWithEmailAndPassword(getAuth(), email, password);
    const { uid } = userCredential.user;

    const db = getFirestore();
    const batch = writeBatch(db);
    // Every signed-in reader can read this profile, so only public details go in it.
    batch.set(doc(db, 'Users', uid), {
      username: username,
      bio: "Hello! I'm new here and ready to trade tales.",
      createdAt: serverTimestamp(),
      lastUpdated: serverTimestamp(),
    });
    // Readable by the owner alone (see firestore.rules).
    batch.set(doc(db, 'Users', uid, 'private', 'account'), { email: email, birthday: birthday });
    await batch.commit();

    return userCredential.user;
  } catch (error: any) {
    throw error;
  }
};

export const loginUser = async (email: string, password: string) => {
  try {
    const userCredential = await signInWithEmailAndPassword(getAuth(), email, password);
    return userCredential.user;
  } catch (error: any) {
    throw error;
  }
};
