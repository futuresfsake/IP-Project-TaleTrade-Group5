import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, TextInput,
   ScrollView, KeyboardAvoidingView,
  Platform, Image, ActivityIndicator,
} from 'react-native';
import { clearChatPeerCache, deleteMyChats } from '../services/chatService';
import { unregisterPush } from '../services/notificationService';
import { deleteMyBlockList } from '../services/safetyService';
import { dialog } from '../component/ui/AppDialog';
import { ChevronRight, User, Trash2, LogOut, MapPin, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, usePreventRemove } from '@react-navigation/native';
import { AppButton, Field, ScreenHeader } from '../component/feed/ui';
import { colors, shadow } from '../theme/colors';
import { getAuth, signOut as firebaseSignOut, deleteUser } from '@react-native-firebase/auth';
import { getFirestore, doc, collection, getDocs, writeBatch } from '@react-native-firebase/firestore';
import { updateUserInDb, fetchUserProfile, updateUserBio, updateUserProfileImage, updateUserSocialLink } from '../services/userService';
import { getActiveSpots, setPreferredSpots, MAX_PREFERRED_SPOTS } from '../services/map/meetupService';
import { cleanPins, nameTheBlanks, placesLeft } from '../services/placeHelpers';
import { takePickedPlaces } from '../services/placePicker';
import type { MeetupSpot, PinnedPlace } from '../types';
import { deleteMyListings } from '../services/feedService';
import { ApiError } from '../services/apiClient';
import { deleteAccountProblem } from '../services/accountHelpers';
import { launchImageLibrary } from 'react-native-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
// import { CLOUDINARY_CLOUD_NAME, CLOUDINARY_UPLOAD_PRESET } from '@env';

// Then in your fetch:
// const response = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload` ...);

const SettingScreen = ({ navigation }: any) => {
  const insets = useSafeAreaInsets();
  const [newName, setNewName] = useState('');
  const [newBio, setNewBio] = useState('');
  const [newSocialLink, setNewSocialLink] = useState('');
  const [profileImage, setProfileImage] = useState<string | null>(null);
  const [tempImage, setTempImage] = useState<string | null>(null);
  const [spots, setSpots] = useState<MeetupSpot[]>([]);
  const [selectedSpots, setSelectedSpots] = useState<string[]>([]);
  const [savedSpots, setSavedSpots] = useState<string[]>([]);
  // The reader's own places, pinned on the map. They are saved with the rest of this screen.
  const [pins, setPins] = useState<PinnedPlace[]>([]);
  const [savedPins, setSavedPins] = useState<PinnedPlace[]>([]);
  const [saving, setSaving] = useState(false);
  // The profile fields as last loaded, to know whether anything is unsaved.
  const [original, setOriginal] = useState<{ name: string; bio: string; link: string } | null>(null);
  const [done, setDone] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const dirty =
    !done &&
    !!original &&
    (newName !== original.name ||
      newBio !== original.bio ||
      newSocialLink !== original.link ||
      tempImage !== profileImage ||
      selectedSpots.join(',') !== savedSpots.join(',') ||
      JSON.stringify(pins) !== JSON.stringify(savedPins));
  usePreventRemove(dirty, ({ data }) => {
    dialog.alert('Discard your changes?', 'They have not been saved.', [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          // Put the saved values back, in case this screen is shown again.
          if (original) {
            setNewName(original.name);
            setNewBio(original.bio);
            setNewSocialLink(original.link);
          }
          setTempImage(profileImage);
          setSelectedSpots(savedSpots);
          setPins(savedPins);
          navigation.dispatch(data.action);
        },
      },
    ]);
  });
  useEffect(() => {
    if (done) navigation.goBack();
  }, [done, navigation]);

  // Load every time the screen is shown, unless that would overwrite unsaved edits.
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  useFocusEffect(
    useCallback(() => {
      // Coming back from the map: show what was chosen there, without reloading over it.
      const picked = takePickedPlaces();
      if (picked) {
        setSelectedSpots(picked.spotIds);
        setPins(picked.pins);
        return;
      }
      if (!dirtyRef.current) loadUserData();
    }, []),
  );

  const loadUserData = async () => {
    const user = getAuth().currentUser;
    if (!user) return;
    setLoadFailed(false);
    // Spots load separately, so a slow spot list never leaves the profile fields empty.
    const spotsRequest = getActiveSpots().catch((): MeetupSpot[] | null => null);
    let userData;
    try {
      // An account without a profile (sign-up was interrupted) starts a new one on save.
      userData = (await fetchUserProfile(user.uid)) ?? { username: user.displayName ?? '' };
    } catch (error) {
      console.warn('Could not load the profile:', error);
      setLoadFailed(true);
      return;
    }
    const fields = { name: userData.username || '', bio: userData.bio || '', link: userData.socialLink || '' };
    setNewName(fields.name);
    setNewBio(fields.bio);
    setNewSocialLink(fields.link);
    setOriginal(fields);
    setProfileImage(userData.photoURL || null);
    setTempImage(userData.photoURL || null);

    const activeSpots = await spotsRequest;
    const saved: string[] = Array.isArray(userData.preferredSpots) ? userData.preferredSpots : [];
    const ownPlaces = cleanPins(userData.preferredPins);
    setPins(ownPlaces);
    setSavedPins(ownPlaces);
    if (activeSpots) {
      setSpots(activeSpots);
      // Drop saved picks that are no longer active so they can't be re-saved.
      const activeIds = new Set(activeSpots.map(s => s.id));
      const stillActive = saved.filter(id => activeIds.has(id));
      setSelectedSpots(stillActive);
      setSavedSpots(stillActive);
    } else {
      // Spots failed to load: keep the saved picks untouched (the card shows its empty state).
      setSelectedSpots(saved);
      setSavedSpots(saved);
    }
  };

  // The system photo picker hands over only the chosen photo, so no permission is needed.
  const handlePickImage = () => {
    launchImageLibrary({ mediaType: 'photo', quality: 0.7 }, (response) => {
      if (response.errorCode) {
        dialog.alert("Could not open your photos", response.errorMessage || "Please try again.");
        return;
      }
      const uri = response.assets?.[0]?.uri;
      if (uri) setTempImage(uri);
    });
  };

  /** Uploads the newly picked photo to Cloudinary and stores its URL. Throws on failure. */
  const uploadPhoto = async (uid: string, uri: string) => {
    // Create the form data for the cloud upload
    const data = new FormData();
    data.append('file', { uri, type: 'image/jpeg', name: 'profile.jpg' } as any);
    // Use your newly created preset and cloud name
    data.append('upload_preset', 'TaleTrade');
    const cloudName = 'dg4xa8pjg';

    const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
      method: 'POST',
      body: data,
    });
    const result = await response.json();
    if (!result.secure_url) {
      // Log the error if Cloudinary returns one (e.g., preset name typo)
      console.error('Cloudinary Error:', result);
      throw new Error('Cloud upload failed. Please check your internet connection.');
    }
    // Save the permanent HTTPS URL to Firestore
    await updateUserProfileImage(uid, result.secure_url);
    setProfileImage(result.secure_url);
    setTempImage(result.secure_url);
  };

  /** Saves everything on this screen: photo, profile fields and meetup spots. */
  const handleSave = async () => {
    const user = getAuth().currentUser;
    // Never save before the profile has loaded: empty fields would overwrite it.
    if (!user || !original) return;

    if (newName.trim().length < 3) {
      dialog.alert("Error", "Username is too short!");
      return;
    }

    setSaving(true);
    try {
      if (tempImage && tempImage !== profileImage) {
        await uploadPhoto(user.uid, tempImage);
      }
      await updateUserInDb(user.uid, newName.trim());
      await updateUserBio(user.uid, newBio.trim());
      await updateUserSocialLink(user.uid, newSocialLink.trim());
      // Only rewrite the spots when they changed (it also updates every owned book).
      const named = nameTheBlanks(pins);
      if (selectedSpots.join(',') !== savedSpots.join(',') || JSON.stringify(named) !== JSON.stringify(savedPins)) {
        await setPreferredSpots(user.uid, selectedSpots, named);
        setSavedSpots(selectedSpots);
        setSavedPins(named);
        setPins(named);
      }
      dialog.alert("Success!", "Your changes are saved ✨", [
        { text: "OK", onPress: () => setDone(true) }
      ]);
    } catch (error: any) {
      dialog.alert("Error", error.message || "Could not save your changes.");
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = () => {
    dialog.alert("Log Out", "Are you sure? 🥺", [
      { text: "Stay", style: "cancel" },
      { text: "Log Out", style: "destructive", onPress: async () => {
        const uid = getAuth().currentUser?.uid;
        // Stop this device receiving the account's notifications while still signed in.
        if (uid) await unregisterPush(uid);
        clearChatPeerCache();
        await firebaseSignOut(getAuth());
      } }
    ]);
  };

  const handleDeleteAccount = () => {
    const user = getAuth().currentUser;
    if (!user) return;
    dialog.alert("Wait! 🥺", "This will delete your account permanently. Proceed?", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete Everything", style: "destructive", onPress: async () => {
        let partlyRemoved = false;
        try {
          // Firebase only allows deleting an account shortly after sign-in.
          // Check first so we never wipe data and then fail to delete the account.
          const lastSignIn = user.metadata.lastSignInTime
            ? new Date(user.metadata.lastSignInTime).getTime()
            : 0;
          if (Date.now() - lastSignIn > 5 * 60 * 1000) {
            dialog.alert("Security Check", "Please log out and log back in before deleting.");
            return;
          }

          // Feed posts can only be removed by the API, and only while the account still exists,
          // so they go first. If that fails, nothing has been deleted yet.
          try {
            await deleteMyListings();
            partlyRemoved = true;
            await deleteMyChats();
          } catch (error) {
            // An app with no API address has no Feed to clean up.
            if (!(error instanceof ApiError && error.code === 'not_configured')) throw error;
          }

          const db = getFirestore();
          const myBooks = await getDocs(collection(db, 'Users', user.uid, 'myBooks'));
          const wishlist = await getDocs(collection(db, 'Users', user.uid, 'wishlist'));

          // Batches are limited to 500 writes, so chunk the refs.
          const refs = [
            ...myBooks.docs.map(d => d.ref),
            ...myBooks.docs.map(d => doc(db, 'bookOwners', d.id, 'owners', user.uid)),
            ...wishlist.docs.map(d => d.ref),
            doc(db, 'Users', user.uid, 'private', 'account'),
            doc(db, 'Users', user.uid),
          ];
          for (let i = 0; i < refs.length; i += 400) {
            const batch = writeBatch(db);
            refs.slice(i, i + 400).forEach(r => batch.delete(r));
            await batch.commit();
            partlyRemoved = true;
          }

          await deleteMyBlockList(user.uid);
          await AsyncStorage.removeItem('user_profile_image');
          await deleteUser(user);
        } catch (error) {
          console.warn('Could not delete the account:', error);
          const problem = deleteAccountProblem(error, partlyRemoved);
          dialog.alert(problem.title, problem.message);
        }
      }}
    ]);
  };

  // Shown even when the profile can't load, so there is always a way to sign out.
  const accountCard = (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>Account</Text>
      <TouchableOpacity style={styles.accountRow} onPress={handleLogout}>
        <LogOut color={colors.purple} size={20} />
        <Text style={styles.accountText}>Log out</Text>
        <ChevronRight color={colors.muted} size={18} />
      </TouchableOpacity>
      <View style={styles.divider} />
      <TouchableOpacity style={styles.accountRow} onPress={handleDeleteAccount}>
        <Trash2 color={colors.danger} size={20} />
        <Text style={[styles.accountText, styles.dangerText]}>Delete account</Text>
        <ChevronRight color={colors.muted} size={18} />
      </TouchableOpacity>
    </View>
  );

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScreenHeader title="Settings" subtitle="Manage your profile and account" onBack={() => navigation.goBack()} />

      {!original ? (
        <View style={styles.pending}>
          {loadFailed ? (
            <>
              <Text style={styles.hint}>Couldn’t load your profile. Check your connection.</Text>
              <AppButton label="Try again" onPress={loadUserData} />
            </>
          ) : (
            <ActivityIndicator size="large" color={colors.primary} />
          )}
          <View style={styles.pendingAccount}>{accountCard}</View>
        </View>
      ) : (
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.flex}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Profile photo</Text>
            <View style={styles.photoRow}>
              <View style={styles.photo}>
                {tempImage ? (
                  <Image source={{ uri: tempImage }} style={styles.photoImage} />
                ) : (
                  <User color={colors.purple} size={28} />
                )}
              </View>
              <AppButton small variant="secondary" label="Change photo" onPress={handlePickImage} />
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Public profile</Text>
            <Field label="Username" value={newName} onChangeText={setNewName} placeholder="Your display name" />
            <Field label="About me" value={newBio} onChangeText={setNewBio} placeholder="Tell us about your favorite books..." multiline />
            <Field
              label="Contact link (FB, IG, etc.)"
              value={newSocialLink}
              onChangeText={setNewSocialLink}
              placeholder="https://facebook.com/yourprofile"
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Meetup preferences</Text>
            <Text style={styles.hint}>
              Where you can meet other readers · {selectedSpots.length + pins.length}/{MAX_PREFERRED_SPOTS} places
            </Text>
            {selectedSpots.length + pins.length === 0 ? (
              <Text style={styles.hint}>
                You haven’t added any places yet. Add the public places you’re happy to meet at; other readers see them on your profile.
              </Text>
            ) : null}

            {selectedSpots.map(id => {
              const spot = spots.find(s => s.id === id);
              return (
                <View key={id} style={styles.pinRow}>
                  <MapPin color={colors.purple} size={18} />
                  <View style={styles.flex}>
                    <Text style={styles.spotName}>{spot?.name ?? 'Meetup spot'}</Text>
                    {spot ? <Text style={styles.spotMeta}>{spot.type} · {spot.city}</Text> : null}
                  </View>
                  <TouchableOpacity
                    accessibilityLabel={`Remove ${spot?.name ?? 'this place'}`}
                    onPress={() => setSelectedSpots(prev => prev.filter(x => x !== id))}
                  >
                    <X color={colors.muted} size={18} />
                  </TouchableOpacity>
                </View>
              );
            })}

            {pins.map((pin, i) => (
              <View key={`${pin.lat}-${pin.lng}`} style={styles.pinRow}>
                <MapPin color={colors.purple} size={18} />
                <TextInput
                  style={styles.pinInput}
                  value={pin.name}
                  onChangeText={name => setPins(prev => prev.map((p, n) => (n === i ? { ...p, name } : p)))}
                  maxLength={60}
                  accessibilityLabel={`Name of your place ${i + 1}`}
                  selectTextOnFocus
                />
                <TouchableOpacity
                  accessibilityLabel={`Remove ${pin.name || 'this place'}`}
                  onPress={() =>
                    dialog.alert('Remove this place?', pin.name, [
                      { text: 'Keep', style: 'cancel' },
                      { text: 'Remove', style: 'destructive', onPress: () => setPins(prev => prev.filter((_, n) => n !== i)) },
                    ])
                  }
                >
                  <X color={colors.muted} size={18} />
                </TouchableOpacity>
              </View>
            ))}

            <Text style={styles.hint}>
              Pick a listed public spot or pin your own on the map. Your places are yours straight away, with no approval.
            </Text>
            <AppButton
              small
              variant="secondary"
              label={placesLeft(selectedSpots.length, pins.length) === 0 ? 'Change my places' : 'Add a place'}
              onPress={() =>
                navigation.navigate('ChooseSpots', { selected: selectedSpots, pins, max: MAX_PREFERRED_SPOTS, returnTo: 'Settings' })
              }
              testID="add-own-place"
            />
          </View>

          <AppButton label="Save changes" onPress={handleSave} loading={saving} />

          {accountCard}
        </ScrollView>
      </KeyboardAvoidingView>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pending: { alignItems: 'center', gap: 16, paddingHorizontal: 20, paddingTop: 60 },
  pendingAccount: { alignSelf: 'stretch', marginTop: 24 },
  container: { flex: 1, backgroundColor: colors.cream },
  content: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 130, gap: 16 },
  card: { backgroundColor: colors.white, borderRadius: 24, padding: 16, gap: 12, ...shadow },
  cardTitle: { fontSize: 16, fontWeight: '800', color: colors.heading },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  photo: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.chip, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  photoImage: { width: '100%', height: '100%' },
  hint: { fontSize: 13, color: colors.muted },
  limit: { color: colors.danger, fontWeight: '700' },
  subTitle: { fontSize: 14, fontWeight: '800', color: colors.heading, marginTop: 8 },
  pinRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.field, paddingHorizontal: 12, borderRadius: 16 },
  pinInput: { flex: 1, minHeight: 44, fontSize: 14, fontWeight: '700', color: colors.ink, padding: 0 },
  spotName: { fontSize: 14, fontWeight: '700', color: colors.ink },
  spotMeta: { fontSize: 12, color: colors.muted, marginTop: 1, textTransform: 'capitalize' },
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  accountText: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.ink },
  dangerText: { color: colors.danger },
  divider: { height: 1, backgroundColor: colors.border },
});

export default SettingScreen;