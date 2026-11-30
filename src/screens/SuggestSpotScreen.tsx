// Suggest a new meetup place (from Settings) and follow what happened to earlier suggestions.
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Map as MapView,
  Camera,
  Marker,
} from '@maplibre/maplibre-react-native';
import type { MapRef } from '@maplibre/maplibre-react-native';
import { usePreventRemove } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MapPin } from 'lucide-react-native';
import { MAPTILER_API_KEY } from '@env';
import { colors, shadow } from '../theme/colors';
import {
  AppButton,
  Chip,
  Field,
  ScreenHeader,
  StatusBadge,
} from '../component/feed/ui';
import { dialog } from '../component/ui/AppDialog';
import { ApiError } from '../services/apiClient';
import { getPlace } from '../services/feedService';
import { computeMapView, getActiveSpots } from '../services/map/meetupService';
import {
  SUGGESTION_LIMITS,
  getMySpotSuggestions,
  submitSpotSuggestion,
  validateSuggestion,
} from '../services/suggestionService';
import type { SuggestionForm } from '../services/suggestionService';
import type {
  ListingStatus,
  MeetupSpot,
  MeetupSpotType,
  SpotSuggestion,
} from '../types';

const MAP_STYLE = `https://api.maptiler.com/maps/streets-v2/style.json?key=${MAPTILER_API_KEY}`;

const TYPES: Array<{ value: MeetupSpotType; label: string }> = [
  { value: 'mall', label: 'Mall' },
  { value: 'library', label: 'Library' },
  { value: 'bookstore', label: 'Bookstore' },
  { value: 'cafe', label: 'Café' },
  { value: 'campus', label: 'Campus' },
  { value: 'other', label: 'Other' },
];

const STATUS: Record<
  SpotSuggestion['status'],
  { badge: ListingStatus; label: string }
> = {
  pending: { badge: 'reserved', label: 'Waiting for review' },
  approved: { badge: 'available', label: 'Approved' },
  declined: { badge: 'unavailable', label: 'Not approved' },
};

const EMPTY: SuggestionForm = {
  name: '',
  type: null,
  point: null,
  city: '',
  address: '',
  openHours: '',
  note: '',
};

const SuggestSpotScreen = ({ navigation }: any) => {
  const insets = useSafeAreaInsets();
  const mapRef = useRef<MapRef>(null);
  // What was last filled in from the map, to tell it apart from what the reader typed.
  const autoName = useRef('');
  const autoCity = useRef('');
  const latestTap = useRef(0);
  const [form, setForm] = useState<SuggestionForm>(EMPTY);
  const [spots, setSpots] = useState<MeetupSpot[] | null>(null);
  const [mine, setMine] = useState<SpotSuggestion[] | null>(null);
  const [mineFailed, setMineFailed] = useState(false);
  const [showProblem, setShowProblem] = useState(false);
  const [sending, setSending] = useState(false);
  // The map opens full screen: inside the scrolling form, dragging it would scroll the page.
  const [picking, setPicking] = useState(false);
  const patch = (changes: Partial<SuggestionForm>) =>
    setForm(prev => ({ ...prev, ...changes }));

  const loadMine = useCallback(async () => {
    setMineFailed(false);
    try {
      setMine(await getMySpotSuggestions());
    } catch {
      setMineFailed(true);
    }
  }, []);

  useEffect(() => {
    loadMine();
    // Existing spots centre the map and help avoid suggesting one twice.
    getActiveSpots()
      .then(setSpots)
      .catch(() => setSpots([]));
  }, [loadMine]);

  const mapView = useMemo(() => computeMapView(spots ?? []), [spots]);

  const openMap = () => {
    Keyboard.dismiss();
    setPicking(true);
  };

  // The phone's back button closes the map first.
  useEffect(() => {
    if (!picking) return;
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        setPicking(false);
        return true;
      },
    );
    return () => subscription.remove();
  }, [picking]);

  const dirty = !!(
    form.point ||
    form.name.trim() ||
    form.address.trim() ||
    form.note.trim()
  );
  usePreventRemove(dirty, ({ data }) => {
    dialog.alert('Discard this suggestion?', 'It has not been sent.', [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => navigation.dispatch(data.action),
      },
    ]);
  });

  /**
   * Marks the place and fills its name and city from the map. Values taken from the map follow
   * the pin; ones the reader typed are left alone.
   */
  const markPlace = async (event: any) => {
    const lngLat = event?.nativeEvent?.lngLat;
    if (!lngLat) return;
    const [lng, lat] = lngLat;
    const tap = ++latestTap.current;
    const replaceable = (value: string, filled: string) =>
      !value.trim() || value === filled;
    // The old spot's details go at once, so they are never shown for the new one.
    setForm(prev => ({
      ...prev,
      point: { lat, lng },
      name: replaceable(prev.name, autoName.current) ? '' : prev.name,
      city: replaceable(prev.city, autoCity.current) ? '' : prev.city,
    }));

    /** The label printed on the map under the tap, if any. */
    const mapLabel = async (): Promise<string | null> => {
      try {
        const features =
          (await mapRef.current?.queryRenderedFeatures(
            event.nativeEvent.point,
          )) ?? [];
        const named = features.find(
          f =>
            f.geometry?.type === 'Point' &&
            (f.properties?.name_en || f.properties?.name),
        );
        return named
          ? String(named.properties?.name_en || named.properties?.name)
          : null;
      } catch {
        return null;
      }
    };
    const [label, place] = await Promise.all([
      mapLabel(),
      getPlace(lat, lng).catch(() => null),
    ]);
    // A slow answer for an earlier tap must not describe the newer pin.
    if (tap !== latestTap.current) return;
    const name = (label ?? place?.name ?? '').slice(0, SUGGESTION_LIMITS.name);
    const city = (place?.city ?? '').slice(0, SUGGESTION_LIMITS.city);
    setForm(prev => {
      const next = { ...prev };
      if (name && !prev.name.trim()) {
        autoName.current = name;
        next.name = name;
      }
      if (city && !prev.city.trim()) {
        autoCity.current = city;
        next.city = city;
      }
      return next;
    });
  };

  const problem = validateSuggestion(form);

  const submit = async () => {
    setShowProblem(true);
    if (problem || !form.point || !form.type) return;
    setSending(true);
    try {
      await submitSpotSuggestion({
        ...form.point,
        type: form.type,
        name: form.name.trim(),
        city: form.city.trim(),
        address: form.address.trim(),
        openHours: form.openHours.trim(),
        note: form.note.trim(),
      });
      setForm(EMPTY);
      setShowProblem(false);
      dialog.alert(
        'Suggestion sent',
        'An admin will review it. You can check its status below.',
      );
      loadMine();
    } catch (e) {
      dialog.alert(
        'Could not send',
        e instanceof ApiError ? e.message : 'Please try again.',
      );
    } finally {
      setSending(false);
    }
  };

  const markers = (
    <>
      {(spots ?? []).map(s => (
        <Marker key={s.id} id={s.id} lngLat={[s.lng, s.lat]}>
          <View style={styles.existing} />
        </Marker>
      ))}
      {form.point ? (
        <Marker
          key={`${form.point.lat}-${form.point.lng}`}
          id="suggested"
          lngLat={[form.point.lng, form.point.lat]}
        >
          <View style={styles.pin}>
            <MapPin color={colors.white} size={20} />
          </View>
        </Marker>
      ) : null}
    </>
  );
  // Start on the pin when there is one, otherwise around the existing spots.
  const startView = form.point
    ? { center: [form.point.lng, form.point.lat] as [number, number], zoom: 15 }
    : 'bounds' in mapView
    ? {
        bounds: mapView.bounds,
        padding: { top: 60, right: 50, bottom: 60, left: 50 },
      }
    : mapView;

  return (
    <View style={styles.root}>
      <KeyboardAvoidingView
        behavior="padding"
        style={[styles.container, { paddingTop: insets.top }]}
      >
        <ScreenHeader
          title="Suggest a place"
          subtitle="Public places only"
          onBack={() => navigation.goBack()}
        />
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: insets.bottom + 32 },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Where is it?</Text>
            {!MAPTILER_API_KEY ? (
              <Text style={styles.hint}>
                The map is not set up in this app, so places can’t be marked.
              </Text>
            ) : !spots ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Open the map to mark the place"
                  activeOpacity={0.85}
                  onPress={openMap}
                  style={styles.mapWrap}
                >
                  {/* A still preview; touches go to the button, so the page scrolls normally. */}
                  {!picking ? (
                    <View style={styles.map} pointerEvents="none">
                      <MapView style={styles.map} mapStyle={MAP_STYLE}>
                        <Camera
                          key={
                            form.point
                              ? `${form.point.lat},${form.point.lng}`
                              : 'all'
                          }
                          initialViewState={startView}
                        />
                        {markers}
                      </MapView>
                    </View>
                  ) : null}
                </TouchableOpacity>
                <AppButton
                  variant="secondary"
                  label={
                    form.point ? 'Move the pin' : 'Open map and drop a pin'
                  }
                  onPress={openMap}
                />
              </>
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>About the place</Text>
            <Field
              label="Name"
              value={form.name}
              onChangeText={name => patch({ name })}
              maxLength={SUGGESTION_LIMITS.name}
              placeholder="Name of the place"
            />
            <View style={styles.chips}>
              {TYPES.map(t => (
                <Chip
                  key={t.value}
                  label={t.label}
                  selected={form.type === t.value}
                  onPress={() => patch({ type: t.value })}
                />
              ))}
            </View>
            <Field
              label="City"
              value={form.city}
              onChangeText={city => patch({ city })}
              maxLength={SUGGESTION_LIMITS.city}
              placeholder="Cebu City"
            />
            <Field
              label="Address (optional)"
              value={form.address}
              onChangeText={address => patch({ address })}
              maxLength={SUGGESTION_LIMITS.address}
            />
            <Field
              label="Opening hours (optional)"
              value={form.openHours}
              onChangeText={openHours => patch({ openHours })}
              maxLength={SUGGESTION_LIMITS.openHours}
              placeholder="10 AM – 9 PM"
            />
            <Field
              label="Why is it a good meetup place? (optional)"
              value={form.note}
              onChangeText={note => patch({ note })}
              maxLength={SUGGESTION_LIMITS.note}
              multiline
            />
            {showProblem && problem ? (
              <Text style={styles.problem} accessibilityLiveRegion="polite">
                {problem}
              </Text>
            ) : null}
            <AppButton
              label="Send for review"
              onPress={submit}
              loading={sending}
            />
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Your suggestions</Text>
            {mineFailed ? (
              <>
                <Text style={styles.hint}>Couldn’t load your suggestions.</Text>
                <AppButton
                  small
                  variant="secondary"
                  label="Try again"
                  onPress={loadMine}
                />
              </>
            ) : !mine ? (
              <ActivityIndicator color={colors.primary} />
            ) : mine.length === 0 ? (
              <Text style={styles.hint}>Nothing suggested yet.</Text>
            ) : (
              mine.map(s => (
                <View key={s.id} style={styles.item}>
                  <Text style={styles.itemName}>{s.name}</Text>
                  <Text style={styles.hint}>{s.city}</Text>
                  <StatusBadge
                    status={STATUS[s.status].badge}
                    label={STATUS[s.status].label}
                  />
                  {s.reviewNote ? (
                    <Text style={styles.review}>“{s.reviewNote}”</Text>
                  ) : null}
                </View>
              ))
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {picking ? (
        <View style={[styles.picker, { paddingTop: insets.top }]}>
          <ScreenHeader
            title="Mark the place"
            subtitle="Drag and pinch to move around"
            onBack={() => setPicking(false)}
          />
          <View style={styles.map}>
            <MapView
              ref={mapRef}
              style={styles.map}
              mapStyle={MAP_STYLE}
              onPress={markPlace}
            >
              <Camera initialViewState={startView} />
              {markers}
            </MapView>
          </View>
          <View
            style={[
              styles.pickerFooter,
              { paddingBottom: Math.max(insets.bottom, 16) },
            ]}
          >
            <Text style={styles.pickerHint}>
              {form.point
                ? form.name.trim() || 'Pin placed. Tap elsewhere to move it.'
                : 'Tap the map to drop a pin. Grey dots are spots we already have.'}
            </Text>
            <AppButton
              label="Use this place"
              onPress={() => setPicking(false)}
              disabled={!form.point}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  container: { flex: 1, backgroundColor: colors.cream },
  picker: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.cream,
  },
  pickerFooter: { paddingHorizontal: 20, paddingTop: 12, gap: 10 },
  pickerHint: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.body,
    textAlign: 'center',
  },
  content: { paddingHorizontal: 20, gap: 12 },
  card: {
    backgroundColor: colors.white,
    borderRadius: 24,
    padding: 16,
    gap: 12,
    ...shadow,
  },
  cardTitle: { fontSize: 16, fontWeight: '800', color: colors.heading },
  hint: { fontSize: 13, color: colors.muted },
  mapWrap: { height: 180, borderRadius: 18, overflow: 'hidden' },
  map: { flex: 1 },
  existing: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#9AA0B4',
    borderWidth: 2,
    borderColor: colors.white,
  },
  pin: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primary,
    borderWidth: 3,
    borderColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  problem: { fontSize: 13, fontWeight: '600', color: colors.danger },
  item: { gap: 4, paddingVertical: 6 },
  itemName: { fontSize: 15, fontWeight: '700', color: colors.ink },
  review: { fontSize: 13, color: colors.body, fontStyle: 'italic' },
});

export default SuggestSpotScreen;
