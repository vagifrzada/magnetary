import type { BoardView } from '@board/shared';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CurrencyProvider } from '../../lib/currency';
import { NetWorthBand, NetWorthBandSkeleton } from './NetWorthBand';

const NET_WORTH: BoardView['netWorth'] = {
  totalMinor: 570000,
  banksMinor: 570000,
  cryptoMinor: 0,
  changeMonthMinor: 12000,
} as BoardView['netWorth'];

describe('NetWorthBand', () => {
  it('draws no woven hem, because the woven pattern is retired', () => {
    const { container } = render(
      <CurrencyProvider>
        <NetWorthBand netWorth={NET_WORTH} currency="USD" />
      </CurrencyProvider>,
    );

    expect(container.querySelector('.woven')).toBeNull();
    expect(container.querySelector('[aria-hidden="true"].absolute')).toBeNull();
  });

  it('draws no woven hem on its loading skeleton either', () => {
    const { container } = render(<NetWorthBandSkeleton />);

    expect(container.querySelector('.woven')).toBeNull();
    expect(container.querySelector('.absolute')).toBeNull();
  });
});
