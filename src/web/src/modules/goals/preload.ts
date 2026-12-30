import { periodKey } from '@magnetary/shared';
import type { Preload } from '../types';
import { goalsQuery } from './hooks';

export const preload: Preload = ({ today }) =>
  (['week', 'month', 'year'] as const).map((kind) => goalsQuery(kind, periodKey(kind, today)));
