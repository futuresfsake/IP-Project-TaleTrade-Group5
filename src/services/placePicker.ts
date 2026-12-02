// Hands the places chosen on the "Meetup spots" screen back to Settings. Navigation params
// cannot reach a screen inside the tabs, so the choice waits here until Settings is shown again.
import type { PinnedPlace } from '../types';

export interface PickedPlaces {
  spotIds: string[];
  pins: PinnedPlace[];
}

let picked: PickedPlaces | null = null;

export const setPickedPlaces = (value: PickedPlaces) => {
  picked = value;
};

/** The waiting choice, once: a second call returns null. */
export const takePickedPlaces = (): PickedPlaces | null => {
  const value = picked;
  picked = null;
  return value;
};
