import { AREA_COUNTRY, PriceArea } from '../models/price.model';

export const VAT_FACTOR = 1.25;
export const STROMSTOTTE_THRESHOLD = 77; // øre/kWh excl. VAT

/**
 * Norgespris fixed price in øre/kWh excl. VAT, newest first. Each rate applies from its
 * `from` delivery date (YYYY-MM-DD, compared as strings) until the next entry takes over.
 */
export const NORGESPRIS_SCHEDULE: readonly { from: string; oreExVat: number }[] = [
  { from: '2027-01-01', oreExVat: 45 },
  { from: '0000-01-01', oreExVat: 40 },
];

/** Norgespris for a delivery date (YYYY-MM-DD, or any string starting with one). */
export function norgesprisOre(isoDate: string, includeVat: boolean): number {
  const day = isoDate.slice(0, 10);
  const entry =
    NORGESPRIS_SCHEDULE.find((e) => e.from <= day) ??
    NORGESPRIS_SCHEDULE[NORGESPRIS_SCHEDULE.length - 1];
  return includeVat ? entry.oreExVat * VAT_FACTOR : entry.oreExVat;
}

/** Norwegian areas exempt from the 25% VAT. */
export const NO_VAT_EXEMPT_AREAS = new Set<PriceArea>(['NO4']);

export function isNorwegianArea(area: PriceArea): boolean {
  return AREA_COUNTRY[area] === 'NO';
}

/** Prices at or below the threshold are untouched; above it, 90% of the excess is covered. */
export function applyStromstotte(rawOre: number): number {
  if (rawOre <= STROMSTOTTE_THRESHOLD) return rawOre;
  return 0.1 * rawOre + 0.9 * STROMSTOTTE_THRESHOLD;
}

/**
 * Raw spot price → the price to display, applying strømstøtte then VAT.
 *
 * VAT, Norgespris and strømstøtte are all Norwegian schemes, so foreign areas are returned
 * untouched no matter how the toggles are set — 15 of the 20 areas are outside Norway.
 */
export function displayOre(
  area: PriceArea,
  rawOre: number,
  includeVat: boolean,
  showStromstotte = false,
): number {
  if (!isNorwegianArea(area)) return rawOre;
  const ore = showStromstotte ? applyStromstotte(rawOre) : rawOre;
  return includeVat && !NO_VAT_EXEMPT_AREAS.has(area) ? ore * VAT_FACTOR : ore;
}
