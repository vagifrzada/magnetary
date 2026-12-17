/**
 * The text size of a figure in a half-width tile, by its digits (the symbol and the separators are narrower): 26 px,
 * then 22 px, then 18 px, so `1,234,567.89 ₼` still fits the 145 px inside a tile on a 390 px phone.
 */
export function halfTileFigureSize(formatted: string): string {
  const digits = formatted.replace(/\D/g, '').length;
  if (digits <= 6) return 'text-[26px]';
  return digits <= 8 ? 'text-[22px]' : 'text-[18px]';
}
