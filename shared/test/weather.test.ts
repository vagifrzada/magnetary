import { describe, expect, it } from 'vitest';
import { conditionOf } from '../src/modules/weather';

describe('conditionOf', () => {
  it.each([
    [0, 'clear', 'Clear sky'],
    [1, 'clear', 'Mostly clear'],
    [2, 'partly-cloudy', 'Partly cloudy'],
    [3, 'cloudy', 'Overcast'],
    [45, 'fog', 'Fog'],
    [51, 'drizzle', 'Light drizzle'],
    [57, 'drizzle', 'Freezing drizzle'],
    [61, 'rain', 'Light rain'],
    [67, 'rain', 'Freezing rain'],
    [75, 'snow', 'Heavy snow'],
    [77, 'snow', 'Snow grains'],
    [80, 'rain', 'Light showers'],
    [82, 'rain', 'Heavy showers'],
    [85, 'snow', 'Snow showers'],
    [95, 'thunder', 'Thunderstorm'],
    [99, 'thunder', 'Thunderstorm with hail'],
  ])('reads WMO code %i as %s (%s)', (code, kind, label) => {
    expect(conditionOf(code)).toEqual({ kind, label });
  });

  it('gives every code Open-Meteo documents a kind and a label', () => {
    const documented = [
      0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99,
    ];
    for (const code of documented) {
      const { kind, label } = conditionOf(code);
      expect(kind, `kind of ${code}`).toBeTruthy();
      expect(label, `label of ${code}`).not.toBe('');
      // The fallback is not how a documented code is drawn, unless it really is cloud.
      if (code !== 3) expect(conditionOf(code)).not.toEqual({ kind: 'cloudy', label: 'Cloudy' });
    }
  });

  it.each([4, 44, 100, -1, 1.5, Number.NaN])('draws the unknown code %s as plain cloud', (code) => {
    expect(conditionOf(code)).toEqual({ kind: 'cloudy', label: 'Cloudy' });
  });
});
