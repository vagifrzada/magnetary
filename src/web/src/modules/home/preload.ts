import type { Preload } from '../types';
import { homeQuery } from './hooks';

export const preload: Preload = ({ currency, today }) => [homeQuery(currency, today)];
