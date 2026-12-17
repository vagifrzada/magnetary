import { CRYPTO_TILES, type CryptoTile } from '@magnetary/shared';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { cryptoTile } from './CryptoTile';

const wallet = (label: string, roiPct: number | null, id = label) => ({ id, label, roiPct });

function renderTile(data: CryptoTile, currency: 'USD' | 'AZN' = 'USD') {
  const { Component } = cryptoTile;
  return render(
    <MemoryRouter>
      <Component data={data} currency={currency} today="2026-12-08" />
    </MemoryRouter>,
  );
}

const tile = () => screen.getByRole('region', { name: 'Crypto' });

describe('CryptoTile', () => {
  it('is the half-width Crypto tile on ink, linking to Accounts', () => {
    renderTile({ totalMinor: 823000, wallets: [wallet('Main', 0.124)] });

    expect(cryptoTile).toMatchObject({ id: CRYPTO_TILES.wallets, title: 'Crypto', order: 80, size: 'half' });
    expect(tile()).toHaveClass('bg-night', 'tile-dark', 'text-white');
    expect(within(tile()).getByRole('link', { name: 'Crypto' })).toHaveAttribute('href', '/accounts');
    expect(within(tile()).getByLabelText('$8,230.00')).toBeInTheDocument();
  });

  it('writes the total in the currency it came in', () => {
    renderTile({ totalMinor: 823000, wallets: [wallet('Main', 0.124)] }, 'AZN');

    expect(within(tile()).getByLabelText('8,230.00 ₼')).toBeInTheDocument();
  });

  it('steps the total down a size by its digits, so a long one stays inside the half-width tile', () => {
    const { unmount } = renderTile({ totalMinor: 823000, wallets: [wallet('Main', 0.124)] });
    expect(within(tile()).getByLabelText('$8,230.00')).toHaveClass('text-[26px]');
    unmount();

    renderTile({ totalMinor: 123456789, wallets: [wallet('Main', 0.124)] }, 'AZN');
    expect(within(tile()).getByLabelText('1,234,567.89 ₼')).toHaveClass('text-[18px]');
    expect(within(tile()).getByLabelText('1,234,567.89 ₼')).not.toHaveClass('text-[26px]');
  });

  it('shows each wallet’s return: a gain in the gain color, a loss with a minus, a dash for none', () => {
    renderTile({ totalMinor: 1, wallets: [wallet('Main', 0.124), wallet('Savings', -0.031), wallet('New', null)] });

    expect(within(tile()).getByText('+12.4%')).toHaveClass('text-gain');
    expect(within(tile()).getByText('−3.1%')).toHaveClass('text-loss');
    expect(within(tile()).getByText('—')).not.toHaveClass('text-gain', 'text-loss');
    expect(within(tile()).getByText('Main')).toBeInTheDocument();
    expect(within(tile()).queryByText(/more/)).not.toBeInTheDocument();
  });

  it('lists three wallets and says how many more with five', () => {
    renderTile({
      totalMinor: 1,
      wallets: ['A', 'B', 'C', 'D', 'E'].map((label) => wallet(label, 0.1)),
    });

    for (const label of ['A', 'B', 'C']) expect(within(tile()).getByText(label)).toBeInTheDocument();
    for (const label of ['D', 'E']) expect(within(tile()).queryByText(label)).not.toBeInTheDocument();
    expect(within(tile()).getByText('+2 more')).toBeInTheDocument();
  });

  it('truncates a long label to one line', () => {
    const long = 'A wallet whose name goes on and on and on and on and on, on.';
    expect(long).toHaveLength(60);
    renderTile({ totalMinor: 1, wallets: [wallet(long, 0.1)] });

    expect(within(tile()).getByText(long)).toHaveClass('truncate');
  });

  it('says how to add a wallet when there is none, with no total', () => {
    renderTile({ totalMinor: 0, wallets: [] });

    expect(within(tile()).getByText('No wallets yet. Add one in Accounts.')).toBeInTheDocument();
    expect(within(tile()).queryByLabelText('$0.00')).not.toBeInTheDocument();
  });
});
