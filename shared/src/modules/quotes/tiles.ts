export const QUOTES_TILES = { today: 'quotes-today' } as const;

/** Today's quote, else the latest one stored, else null while none has arrived yet. */
export type QuoteTile = { quote: { text: string; author: string } | null };
