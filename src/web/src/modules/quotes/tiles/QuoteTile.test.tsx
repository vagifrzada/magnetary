import { QUOTES_TILES } from '@magnetary/shared';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { quoteTile } from './QuoteTile';

function renderTile(quote: { text: string; author: string } | null) {
  const { Component } = quoteTile;
  return render(
    <MemoryRouter>
      <Component data={{ quote }} currency="USD" today="2026-12-14" />
    </MemoryRouter>,
  );
}

const tile = () => screen.getByRole('region', { name: 'Quote of the day' });

describe('QuoteTile', () => {
  it('is the wide quote tile right after the greeting', () => {
    expect(quoteTile).toMatchObject({ id: QUOTES_TILES.today, title: 'Quote of the day', order: 15, size: 'wide' });
  });

  it('shows the day’s quote with who said it', () => {
    renderTile({ text: 'A goal is a dream with a deadline.', author: 'Napoleon Hill' });

    expect(within(tile()).getByText('A goal is a dream with a deadline.')).toBeInTheDocument();
    expect(within(tile()).getByRole('figure')).toHaveTextContent('Napoleon Hill');
    // The owner doesn't want an attribution link to the quote service, in the tile or anywhere in it.
    expect(within(tile()).queryByRole('link')).not.toBeInTheDocument();
    expect(tile()).not.toHaveTextContent(/zenquotes/i);
  });

  it('says the quote is on its way when there is none', () => {
    renderTile(null);

    expect(within(tile()).getByText('Today’s quote is on its way.')).toBeInTheDocument();
    expect(within(tile()).queryByRole('figure')).not.toBeInTheDocument();
    expect(within(tile()).queryByRole('link')).not.toBeInTheDocument();
  });
});
