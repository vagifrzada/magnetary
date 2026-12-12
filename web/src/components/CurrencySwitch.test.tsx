import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { CurrencyProvider } from '../lib/currency';
import { CurrencySwitch } from './CurrencySwitch';

function renderSwitch() {
  return render(
    <CurrencyProvider>
      <CurrencySwitch />
    </CurrencyProvider>,
  );
}

describe('CurrencySwitch', () => {
  it('offers only USD and AZN, with USD pressed by default', () => {
    renderSwitch();

    const buttons = screen.getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(['USD', 'AZN']);
    expect(screen.getByRole('button', { name: 'USD' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'AZN' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('is a labelled group', () => {
    renderSwitch();

    expect(screen.getByRole('group', { name: 'Display currency' })).toBeInTheDocument();
  });

  it('switches to AZN on click and remembers it', async () => {
    renderSwitch();

    await userEvent.click(screen.getByRole('button', { name: 'AZN' }));

    expect(screen.getByRole('button', { name: 'AZN' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'USD' })).toHaveAttribute('aria-pressed', 'false');
    expect(window.localStorage.getItem('magnetary.currency')).toBe('AZN');
  });

  it('can be driven from the keyboard', async () => {
    const user = userEvent.setup();
    renderSwitch();

    await user.tab();
    expect(screen.getByRole('button', { name: 'USD' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'AZN' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'AZN' })).toHaveAttribute('aria-pressed', 'true');

    await user.tab({ shift: true });
    await user.keyboard(' ');
    expect(screen.getByRole('button', { name: 'USD' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows the stored currency as pressed', () => {
    window.localStorage.setItem('magnetary.currency', 'AZN');

    renderSwitch();

    expect(screen.getByRole('button', { name: 'AZN' })).toHaveAttribute('aria-pressed', 'true');
  });
});
