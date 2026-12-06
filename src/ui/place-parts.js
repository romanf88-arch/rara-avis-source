// Pieces the Progress card and the Look closer screen share: the summary, names, and point counts.
import { placeItem } from './state.js';
import { placeSummary } from '../core/place-layout.js';

export const points = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'point' : 'points'}`;

/** "a brass telescope" becomes "the brass telescope". */
export const theName = (name) => name.replace(/^(a|an|the|some)\s+/i, 'the ');

export const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** The summary sentence for the place as it is now. */
export function summaryOf(place) {
  const bought = place.layout.placed.filter((p) => !p.entryId).map((p) => (placeItem(p.item) || {}).name).filter(Boolean);
  const wordCount = place.layout.placed.filter((p) => p.entryId).length;
  const worn = place.replay.things.some((t) => t.worn);
  return placeSummary({ stageLabel: place.stage.label, bought, wordCount, worn });
}
