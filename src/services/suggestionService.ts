// Meetup places readers ask to have added, served by TaleTrade's API. An admin reviews them.
import { apiRequest } from './apiClient';
import type { SpotSuggestion, SpotSuggestionInput } from '../types';

export const SUGGESTION_LIMITS = { name: 60, city: 60, address: 120, openHours: 80, note: 280 };

export const submitSpotSuggestion = (input: SpotSuggestionInput) =>
  apiRequest<SpotSuggestion>('POST', '/v1/spot-suggestions', { body: input });

export const getMySpotSuggestions = async (): Promise<SpotSuggestion[]> =>
  (await apiRequest<{ items: SpotSuggestion[] }>('GET', '/v1/me/spot-suggestions')).items;

export interface SuggestionForm {
  name: string;
  type: SpotSuggestionInput['type'] | null;
  point: { lat: number; lng: number } | null;
  city: string;
  address: string;
  openHours: string;
  note: string;
}

/** First problem with the form, or null when it can be sent. */
export const validateSuggestion = (form: SuggestionForm): string | null => {
  if (!form.point) return 'Tap the map to mark where the place is.';
  if (form.name.trim().length < 3) return 'Enter the name of the place (at least 3 characters).';
  if (!form.type) return 'Choose what kind of place it is.';
  if (!form.city.trim()) return 'Enter the city.';
  return null;
};
