import type { WebModule } from '../types';
import { quoteTile } from './tiles/QuoteTile';

/** A quote a day on Home, under the greeting. It has no page of its own. */
export const quotesModule: WebModule = { id: 'quotes', tiles: [quoteTile], routes: [] };
