import { expect, it } from 'vitest';
import { roiOf, type RoiEntry } from '../src/modules/crypto/roi';

const e = (o: Partial<RoiEntry>): RoiEntry => ({ direction: 'in', usdMinor: 0, hidden: false, ...o });

it('computes ROI; gas only shows through the lower value', () => {
  // $1,000 in, $300 out, $5 of gas paid → value 69,500 instead of 70,000
  expect(roiOf([e({ usdMinor: 100000 }), e({ direction: 'out', usdMinor: 30000 })], 69500)).toEqual({
    inMinor: 100000,
    netInMinor: 70000,
    roiMinor: -500,
    roiPct: -0.005,
  });
});

it('a move between two tracked wallets leaves both ROI $ unchanged apart from gas', () => {
  // wallet a: $1,000 in, then sends $500 to wallet b paying $2 of gas; b receives $500
  expect(roiOf([e({ usdMinor: 100000 }), e({ direction: 'out', usdMinor: 50000 })], 49800)).toEqual({
    inMinor: 100000,
    netInMinor: 50000,
    roiMinor: -200,
    roiPct: -0.002,
  });
  expect(roiOf([e({ usdMinor: 50000 })], 50000)).toEqual({ inMinor: 50000, netInMinor: 50000, roiMinor: 0, roiPct: 0 });
});

it('skips unpriced and hand-hidden transfers', () => {
  expect(roiOf([e({ usdMinor: null }), e({ usdMinor: 900, hidden: true }), e({ usdMinor: 1000 })], 1500)).toEqual({
    inMinor: 1000,
    netInMinor: 1000,
    roiMinor: 500,
    roiPct: 0.5,
  });
});

it('skips an outgoing transfer that is unpriced or hidden by hand', () => {
  const entries = [
    e({ usdMinor: 1000 }),
    e({ direction: 'out', usdMinor: null }),
    e({ direction: 'out', usdMinor: 400, hidden: true }),
  ];
  expect(roiOf(entries, 1000)).toEqual({ inMinor: 1000, netInMinor: 1000, roiMinor: 0, roiPct: 0 });
});

it('has no ROI % without money in', () => {
  expect(roiOf([], 0)).toEqual({ inMinor: 0, netInMinor: 0, roiMinor: 0, roiPct: null });
});

it('has a negative net in, and no ROI %, when only money went out', () => {
  expect(roiOf([e({ direction: 'out', usdMinor: 2000 })], 0)).toEqual({
    inMinor: 0,
    netInMinor: -2000,
    roiMinor: 2000,
    roiPct: null,
  });
});
