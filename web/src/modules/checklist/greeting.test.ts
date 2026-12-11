import { describe, expect, it } from 'vitest';
import { greeting } from './greeting';

describe('greeting', () => {
  it.each([
    [5, 'Morning.'],
    [11, 'Morning.'],
    [12, 'Afternoon.'],
    [17, 'Afternoon.'],
    [18, 'Evening.'],
    [3, 'Evening.'],
  ])('says hello at %i o’clock', (hour, hello) => {
    expect(greeting(hour, 0, 0).hello).toBe(hello);
  });

  it.each([
    [0, 0, 'Nothing on today’s list yet.'],
    [0, 3, 'All done for today.'],
    [1, 3, 'One thing left today.'],
    [4, 7, 'Four things left today.'],
    [10, 12, 'Ten things left today.'],
    [11, 12, '11 things left today.'],
  ])('says %i open of %i as “%s”', (open, total, line) => {
    expect(greeting(9, open, total).line).toBe(line);
  });
});
