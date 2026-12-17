import type { WebModule } from '../types';
import { weatherTile } from './tiles/WeatherTile';

/** The weather on Home, from the forecast the server stores. It has no page of its own. */
export const weatherModule: WebModule = { id: 'weather', tiles: [weatherTile], routes: [] };
