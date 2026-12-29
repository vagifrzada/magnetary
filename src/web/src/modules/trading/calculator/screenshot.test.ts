import { expect, it } from 'vitest';
import { compute, DEFAULT_COSTS, DEFAULT_INPUTS } from './compute';
import { filled } from './screenshot';

const last = { ...DEFAULT_INPUTS, symbol: 'PUMP', slMode: 'price' as const, sl: '90', entry: '100' };

it('puts a chart’s position in and keeps the person’s own coin, risk and leverage', () => {
  const read = { side: 'short' as const, entry: '0.003167', stop: '0.003303', targets: ['0.002865', '0.0025'] };
  const inputs = filled(last, read)!;
  expect(inputs).toMatchObject({ side: 'short', entry: '0.003167', sl: '0.003303', tpMode: 'price', tp: '0.002865' });
  expect([inputs.symbol, inputs.risk, inputs.leverage]).toEqual(['PUMP', last.risk, last.leverage]);
  const { errors, position } = compute(inputs, DEFAULT_COSTS);
  expect(errors).toEqual({});
  expect(position!.stop.gross).toBeCloseTo(30, 6);
});

it('never leaves the last trade’s price where the chart showed none', () => {
  const read = { side: null, entry: '105', stop: null, targets: [] };
  expect(filled(last, read)).toMatchObject({ side: 'long', entry: '105', sl: '', tpMode: 'r', tp: '3' });
  expect(filled({ ...last, tpMode: 'price', tp: '130' }, read)).toMatchObject({ tp: '' });
  expect(filled(last, { ...read, entry: null })).toBeNull();
});
