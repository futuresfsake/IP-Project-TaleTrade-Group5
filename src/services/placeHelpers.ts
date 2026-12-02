// A reader's own meetup places: spots they pinned on the map themselves. They are saved at once
// in the reader's profile (`preferredPins`); no admin has to approve them.
import type { PinnedPlace } from '../types';

/** Curated spots and own places share one limit. */
export const MAX_PLACES = 3;
export const MAX_PLACE_NAME = 60;

/** The id the API gives an own place, so every screen names it the same way. */
export const pinSpotId = (pin: { lat: number; lng: number }): string => `pin-${pin.lat},${pin.lng}`;

/** What is safe to use from a saved profile: well-formed places only, at most MAX_PLACES. */
export const cleanPins = (value: unknown): PinnedPlace[] => {
  if (!Array.isArray(value)) return [];
  const pins: PinnedPlace[] = [];
  for (const raw of value) {
    const pin = raw as Partial<PinnedPlace> | null;
    if (
      pin &&
      typeof pin.name === 'string' &&
      pin.name.trim() &&
      typeof pin.lat === 'number' &&
      typeof pin.lng === 'number' &&
      Number.isFinite(pin.lat) &&
      Number.isFinite(pin.lng) &&
      Math.abs(pin.lat) <= 90 &&
      Math.abs(pin.lng) <= 180
    ) {
      pins.push({ name: pin.name.trim().slice(0, MAX_PLACE_NAME), lat: pin.lat, lng: pin.lng });
    }
    if (pins.length === MAX_PLACES) break;
  }
  return pins;
};

/** Gives blank names a default, as the listing form does. */
export const nameTheBlanks = (pins: PinnedPlace[]): PinnedPlace[] =>
  pins.map((p, i) => ({ ...p, name: p.name.trim() || `Pinned location ${i + 1}` }));

/** How many more places can be added, never below zero. */
export const placesLeft = (curatedCount: number, pinCount: number): number =>
  Math.max(0, MAX_PLACES - curatedCount - pinCount);
