import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BottomSheet } from './BottomSheet';
import { ChartTable } from './ChartTable';
import { CheckRow } from './CheckRow';
import { LimitBar } from './LimitBar';
import { LoadError } from './parts';
import { PeriodSwitcher } from './PeriodSwitcher';
import { ReorderList } from './ReorderList';
import { RollingNumber } from './RollingNumber';
import { Switch } from './Switch';
import { TileFrame } from './Tile';
import { ToastProvider, useToast } from './Toast';

/*
 * Motion reads `(prefers-reduced-motion)` once per module and then follows the query's change
 * events, so every test shares one fake query and flips it through `setReducedMotion`.
 */
let reduceMotion = false;
const reducedMotionListeners = new Set<() => void>();

function fakeMediaQuery(media: string, matches: () => boolean) {
  const reducedMotion = media.includes('reduced-motion');
  return {
    media,
    get matches() {
      return matches();
    },
    onchange: null,
    addEventListener: (_type: string, listener: () => void) => {
      if (reducedMotion) reducedMotionListeners.add(listener);
    },
    removeEventListener: (_type: string, listener: () => void) => {
      reducedMotionListeners.delete(listener);
    },
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  };
}

function setReducedMotion(value: boolean) {
  reduceMotion = value;
  reducedMotionListeners.forEach((listener) => listener());
}

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (media: string) => fakeMediaQuery(media, () => media.includes('reduced-motion') && reduceMotion),
  });
});

beforeEach(() => {
  // Motion warns once that reduced motion is on; that notice is expected here, anything else is not.
  const warn = console.warn.bind(console);
  vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
    if (String(args[0]).includes('Reduced Motion enabled')) return;
    warn(...args);
  });
});

afterEach(() => {
  setReducedMotion(false);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The digits a sighted person sees (the screen reader copy is a separate, hidden node). */
function visibleText(amount: HTMLElement) {
  return amount.querySelector('[aria-hidden="true"]')?.textContent;
}

describe('RollingNumber', () => {
  it('shows the final amount at once under reduced motion, also after the value and currency change', () => {
    setReducedMotion(true);
    const { rerender } = render(<RollingNumber minor={1243000} currency="USD" />);

    expect(visibleText(screen.getByLabelText('$12,430.00'))).toBe('$12,430.00');

    rerender(<RollingNumber minor={2113100} currency="AZN" />);

    expect(visibleText(screen.getByLabelText('21,131.00 ₼'))).toBe('21,131.00 ₼');
  });

  it('starts on its value without rolling when it first appears', () => {
    render(<RollingNumber minor={1243000} currency="USD" />);

    expect(visibleText(screen.getByLabelText('$12,430.00'))).toBe('$12,430.00');
  });

  it('puts the final value in its label at once and rolls the visible digits up to it', async () => {
    const { rerender } = render(<RollingNumber minor={1000} currency="USD" />);

    rerender(<RollingNumber minor={2113100} currency="USD" />);

    const amount = screen.getByLabelText('$21,131.00');
    expect(amount).toHaveAttribute('aria-live', 'polite');
    expect(visibleText(amount)).toBe('$10.00');
    await waitFor(() => expect(visibleText(amount)).toBe('$21,131.00'), { timeout: 3000 });
  });

  it('keeps the rolling digits away from screen readers and gives them the final value as text', () => {
    render(<RollingNumber minor={1243000} currency="USD" />);

    const amount = screen.getByLabelText('$12,430.00');
    const spoken = [...amount.children].filter((child) => child.getAttribute('aria-hidden') !== 'true');
    expect(spoken.map((child) => child.textContent)).toEqual(['$12,430.00']);
  });

  it('formats a negative amount with the sign before the symbol', () => {
    setReducedMotion(true);
    render(<RollingNumber minor={-750} currency="USD" />);

    expect(visibleText(screen.getByLabelText('-$7.50'))).toBe('-$7.50');
  });

  it('shows the new currency format when only the currency changes', () => {
    const { rerender } = render(<RollingNumber minor={90000} currency="USD" />);

    rerender(<RollingNumber minor={90000} currency="AZN" />);

    expect(visibleText(screen.getByLabelText('900.00 ₼'))).toBe('900.00 ₼');
  });

  it('passes its class through for size and color', () => {
    render(<RollingNumber minor={0} currency="AZN" className="text-pomegranate" />);

    expect(screen.getByLabelText('0.00 ₼')).toHaveClass('num', 'text-pomegranate');
  });
});

describe('LoadError', () => {
  it('offers Try again as a teal pill that is 44 px tall, and says so while it retries', () => {
    const { rerender } = render(<LoadError message="Couldn’t load this." onRetry={() => {}} retrying={false} />);

    expect(screen.getByRole('button', { name: 'Try again' })).toHaveClass(
      'min-h-11',
      'rounded-full',
      'bg-teal',
      'text-white',
    );
    expect(screen.getByRole('button', { name: 'Try again' })).not.toHaveClass('border');

    rerender(<LoadError message="Couldn’t load this." onRetry={() => {}} retrying />);
    expect(screen.getByRole('button', { name: 'Trying…' })).toBeDisabled();
  });
});

describe('LimitBar', () => {
  function bar() {
    return screen.getByRole('progressbar', { name: 'Groceries' });
  }

  function fill() {
    return bar().querySelector<HTMLElement>('[data-part="fill"]')!;
  }

  it('is a labeled progress bar from 0 to 100', () => {
    render(<LimitBar spentMinor={10000} limitMinor={50000} label="Groceries" />);

    expect(bar()).toHaveAttribute('aria-valuemin', '0');
    expect(bar()).toHaveAttribute('aria-valuemax', '100');
    expect(bar()).toHaveAttribute('aria-valuenow', '20');
    expect(bar()).toHaveAttribute('data-state', 'ok');
  });

  it('is made of spans only, so it can sit inside a button', () => {
    render(<LimitBar spentMinor={10000} limitMinor={50000} label="Groceries" />);

    expect(bar().tagName).toBe('SPAN');
    expect(bar().querySelectorAll('div')).toHaveLength(0);
    expect(fill().tagName).toBe('SPAN');
    expect(bar()).toHaveClass('block');
    expect(fill()).toHaveClass('block');
  });

  it('turns to the warning state at 84%', () => {
    render(<LimitBar spentMinor={42000} limitMinor={50000} label="Groceries" />);

    expect(bar()).toHaveAttribute('data-state', 'warn');
    expect(bar()).toHaveAttribute('aria-valuenow', '84');
  });

  it('warns from exactly 80%', () => {
    render(<LimitBar spentMinor={40000} limitMinor={50000} label="Groceries" />);

    expect(bar()).toHaveAttribute('data-state', 'warn');
    expect(bar()).toHaveAttribute('aria-valuenow', '80');
  });

  it('is over at 120% and clamps the value to 100', () => {
    render(<LimitBar spentMinor={60000} limitMinor={50000} label="Groceries" />);

    expect(bar()).toHaveAttribute('data-state', 'over');
    expect(bar()).toHaveAttribute('aria-valuenow', '100');
  });

  it('clamps a spend ten times the limit to 100', () => {
    render(<LimitBar spentMinor={500000} limitMinor={50000} label="Groceries" />);

    expect(bar()).toHaveAttribute('aria-valuenow', '100');
  });

  it('is ok and empty with no limit and nothing spent', () => {
    render(<LimitBar spentMinor={0} limitMinor={0} label="Groceries" />);

    expect(bar()).toHaveAttribute('data-state', 'ok');
    expect(bar()).toHaveAttribute('aria-valuenow', '0');
  });

  it('is over with a zero limit once anything is spent', () => {
    render(<LimitBar spentMinor={100} limitMinor={0} label="Groceries" />);

    expect(bar()).toHaveAttribute('data-state', 'over');
    expect(bar()).toHaveAttribute('aria-valuenow', '100');
  });

  it('stays at 0 when refunds make the spend negative', () => {
    render(<LimitBar spentMinor={-2500} limitMinor={50000} label="Groceries" />);

    expect(bar()).toHaveAttribute('data-state', 'ok');
    expect(bar()).toHaveAttribute('aria-valuenow', '0');
  });

  it('draws the fill at its width at once, with no knit-in', () => {
    render(<LimitBar spentMinor={42000} limitMinor={50000} label="Groceries" />);

    expect(fill().style.width).toBe('84%');
    expect(bar().querySelectorAll('[data-part="segment"], [data-part="knot"]')).toHaveLength(0);
  });

  it.each([
    ['ok', 10000, 'bg-teal'],
    ['warn', 42000, 'bg-warn'],
    ['over', 60000, 'bg-pomegranate'],
  ])('colors the fill for the %s state', (_state, spent, color) => {
    render(<LimitBar spentMinor={spent} limitMinor={50000} label="Groceries" />);

    expect(fill()).toHaveClass(color);
  });

  describe('value text', () => {
    it.each([
      ['ok', 21000, 50000, '42% used'],
      ['warn', 42000, 50000, '84% used, close to the limit'],
      ['over', 56000, 50000, '112% used, over the limit'],
      ['over with no limit', 100, 0, 'Over the limit'],
      ['ok with no limit and no spend', 0, 0, '0% used'],
      ['ok with a refund', -2500, 50000, '0% used'],
    ])('reads %s as a sentence', (_name, spent, limit, text) => {
      render(<LimitBar spentMinor={spent} limitMinor={limit} label="Groceries" />);

      expect(bar()).toHaveAttribute('aria-valuetext', text);
    });

    it('keeps the real percent in the text while the value stays clamped to 100', () => {
      render(<LimitBar spentMinor={56000} limitMinor={50000} label="Groceries" />);

      expect(bar()).toHaveAttribute('aria-valuenow', '100');
      expect(bar()).toHaveAttribute('aria-valuetext', '112% used, over the limit');
    });
  });
});

/** WCAG relative luminance contrast of `foreground` at `alpha` over `background`, against `against`. */
function contrastOf(foreground: string, alpha: number, background: string, against: string) {
  const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const linear = (value: number) => {
    const unit = value / 255;
    return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  };
  const luminance = (rgb: number[]) => 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
  const behind = channels(background);
  const blended = channels(foreground).map((value, at) => value * alpha + behind[at] * (1 - alpha));
  const [lighter, darker] = [luminance(blended), luminance(channels(against))].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('CheckRow', () => {
  it('draws the unchecked box edge in ink, at 3:1 or more against white, the page and the butter tile', () => {
    render(<CheckRow checked={false} onToggle={() => {}} label="Gym" />);
    const box = screen.getByRole('checkbox', { name: 'Gym' }).querySelector('span[aria-hidden]');

    // The only visible edge of the control (WCAG 1.4.11): a solid ink border, over whichever tile it sits on.
    expect(box).toHaveClass('border-2', 'border-ink');
    for (const background of ['#FFFFFF', '#EEF0F5', '#FFD95C']) {
      expect(contrastOf('#18202B', 1, background, background)).toBeGreaterThanOrEqual(3);
    }
  });

  it('is an unchecked checkbox named by its label that calls onToggle on click', async () => {
    const onToggle = vi.fn();
    render(<CheckRow checked={false} onToggle={onToggle} label="Gym" />);

    const row = screen.getByRole('checkbox', { name: 'Gym' });
    expect(row).toHaveAttribute('aria-checked', 'false');

    await userEvent.click(row);

    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('shows a checked row with its label struck through', () => {
    render(<CheckRow checked onToggle={() => {}} label="Gym" />);

    expect(screen.getByRole('checkbox', { name: 'Gym' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Gym')).toHaveClass('line-through');
  });

  it('does not strike through an unchecked label', () => {
    render(<CheckRow checked={false} onToggle={() => {}} label="Gym" />);

    expect(screen.getByText('Gym')).not.toHaveClass('line-through');
  });

  it('toggles from the keyboard with Space and Enter', async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    render(<CheckRow checked={false} onToggle={onToggle} label="Gym" />);

    await user.tab();
    expect(screen.getByRole('checkbox', { name: 'Gym' })).toHaveFocus();
    await user.keyboard(' ');
    await user.keyboard('{Enter}');

    expect(onToggle).toHaveBeenCalledTimes(2);
  });

  it('shows the tag and meta and describes the row with them', () => {
    render(<CheckRow checked={false} onToggle={() => {}} label="Internet" tag="from Dec 7" meta="$25.00" />);

    const row = screen.getByRole('checkbox', { name: 'Internet' });
    expect(screen.getByText('from Dec 7')).toBeInTheDocument();
    expect(screen.getByText('$25.00')).toHaveClass('num');
    expect(row).toHaveAccessibleDescription('from Dec 7 $25.00');
  });

  it('has no description without a tag or meta', () => {
    render(<CheckRow checked={false} onToggle={() => {}} label="Gym" />);

    expect(screen.getByRole('checkbox', { name: 'Gym' })).not.toHaveAttribute('aria-describedby');
  });
});

function SheetHarness({ children }: { children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Add expense
      </button>
      <BottomSheet open={open} onClose={() => setOpen(false)} title="Add expense">
        {children ?? (
          <>
            <label>
              Amount
              <input />
            </label>
            <label>
              Note
              <input />
            </label>
            <button type="button">Save</button>
          </>
        )}
      </BottomSheet>
    </>
  );
}

describe('PeriodSwitcher', () => {
  function renderSwitcher(onPrevious = vi.fn(), onNext = vi.fn()) {
    render(
      <PeriodSwitcher
        label="Tue, Dec 8"
        previousLabel="Previous day"
        nextLabel="Next day"
        onPrevious={onPrevious}
        onNext={onNext}
      />,
    );
  }

  it('names its step buttons and calls back on each', async () => {
    const user = userEvent.setup();
    const onPrevious = vi.fn();
    const onNext = vi.fn();
    renderSwitcher(onPrevious, onNext);

    await user.click(screen.getByRole('button', { name: 'Previous day' }));
    expect(onPrevious).toHaveBeenCalledTimes(1);
    expect(onNext).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Next day' }));
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onPrevious).toHaveBeenCalledTimes(1);
  });

  it('draws each step button as a round 40 px button inside the white pill', () => {
    renderSwitcher();

    for (const name of ['Previous day', 'Next day']) {
      const button = screen.getByRole('button', { name });
      expect(button).toHaveClass('size-10', 'rounded-full');
      expect(button.parentElement).toHaveClass('rounded-full', 'bg-white');
    }
  });

  it('shows the label between the step buttons', () => {
    renderSwitcher();

    const previous = screen.getByRole('button', { name: 'Previous day' });
    const next = screen.getByRole('button', { name: 'Next day' });
    const label = screen.getByText('Tue, Dec 8');
    expect(previous.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(label.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('Switch', () => {
  it('is a switch named by its label and described by its hint, and reports the new state', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(
      <Switch label="Active" hint="Bills that are off stay out." checked={false} onChange={onChange} />,
    );

    const toggle = screen.getByRole('switch', { name: 'Active' });
    expect(toggle).not.toBeChecked();
    expect(toggle).toHaveAccessibleDescription('Bills that are off stay out.');

    await user.click(toggle);
    expect(onChange).toHaveBeenLastCalledWith(true);

    rerender(<Switch label="Active" hint="Bills that are off stay out." checked onChange={onChange} />);
    expect(screen.getByRole('switch', { name: 'Active' })).toBeChecked();
    await user.click(screen.getByRole('switch', { name: 'Active' }));
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it('works without a hint and can be disabled', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Switch label="Fills Checklist" checked={false} onChange={onChange} disabled />);

    const toggle = screen.getByRole('switch', { name: 'Fills Checklist' });
    expect(toggle).toBeDisabled();
    expect(toggle).not.toHaveAttribute('aria-describedby');
    await user.click(toggle);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('ReorderList', () => {
  const ITEMS = [
    { id: 'a', text: 'Stretch' },
    { id: 'b', text: 'Water the plants' },
    { id: 'c', text: 'Read' },
  ];

  function renderList(onReorder: (ids: string[]) => Promise<unknown>, items = ITEMS) {
    return render(
      <ReorderList
        items={items}
        idOf={(item) => item.id}
        labelOf={(item) => item.text}
        onReorder={onReorder}
        renderRow={(item) => <span>{item.text}</span>}
      />,
    );
  }

  const order = () => screen.getAllByRole('listitem').map((row) => row.textContent);

  it('saves the order after Move down and shows it at once', async () => {
    const user = userEvent.setup();
    const saving = deferredPromise();
    const onReorder = vi.fn(() => saving.promise);
    renderList(onReorder);

    await user.click(within(screen.getByRole('group', { name: 'Stretch' })).getByRole('button', { name: 'Move down' }));

    expect(onReorder).toHaveBeenCalledWith(['b', 'a', 'c']);
    // The save has not settled, and the new order is already there.
    expect(order()).toEqual(['Water the plants', 'Stretch', 'Read']);
    saving.resolve();
  });

  it('disables Move up on the first row and Move down on the last', () => {
    renderList(vi.fn(() => Promise.resolve()));

    const first = screen.getByRole('group', { name: 'Stretch' });
    const last = screen.getByRole('group', { name: 'Read' });
    expect(within(first).getByRole('button', { name: 'Move up' })).toBeDisabled();
    expect(within(first).getByRole('button', { name: 'Move down' })).toBeEnabled();
    expect(within(last).getByRole('button', { name: 'Move down' })).toBeDisabled();
    expect(within(last).getByRole('button', { name: 'Move up' })).toBeEnabled();
  });

  it('shows the items’ own order again when saving fails', async () => {
    const user = userEvent.setup();
    const onReorder = vi.fn(() => Promise.reject(new Error('offline')));
    renderList(onReorder);

    await user.click(within(screen.getByRole('group', { name: 'Stretch' })).getByRole('button', { name: 'Move down' }));

    await waitFor(() => expect(order()).toEqual(['Stretch', 'Water the plants', 'Read']));
    expect(onReorder).toHaveBeenCalledTimes(1);
  });

  it('keeps the newest order shown until every save has settled', async () => {
    const user = userEvent.setup();
    const first = deferredPromise();
    const second = deferredPromise();
    const onReorder = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    renderList(onReorder);

    await user.click(within(screen.getByRole('group', { name: 'Stretch' })).getByRole('button', { name: 'Move down' }));
    await user.click(within(screen.getByRole('group', { name: 'Stretch' })).getByRole('button', { name: 'Move down' }));
    expect(onReorder).toHaveBeenLastCalledWith(['b', 'c', 'a']);
    expect(order()).toEqual(['Water the plants', 'Read', 'Stretch']);

    first.resolve();
    await act(async () => {
      await first.promise;
    });
    // The second save is still in flight, so its order stays.
    expect(order()).toEqual(['Water the plants', 'Read', 'Stretch']);

    second.resolve();
    await waitFor(() => expect(order()).toEqual(['Stretch', 'Water the plants', 'Read']));
  });

  it('gives a lone row no move buttons and an empty list nothing', () => {
    const { rerender } = renderList(vi.fn(), ITEMS.slice(0, 1));
    expect(screen.getByText('Stretch')).toBeInTheDocument();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();

    rerender(<ReorderList items={[]} idOf={() => ''} labelOf={() => ''} onReorder={vi.fn()} renderRow={() => null} />);
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});

function deferredPromise() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('BottomSheet', () => {
  it('renders nothing while closed', () => {
    render(
      <BottomSheet open={false} onClose={() => {}} title="Add expense">
        <input />
      </BottomSheet>,
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('is a modal dialog named by its title', () => {
    render(
      <BottomSheet open onClose={() => {}} title="Add expense">
        <input />
      </BottomSheet>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Add expense' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
  });

  it('renders into document.body, outside the component tree', () => {
    const { container } = render(
      <BottomSheet open onClose={() => {}} title="Add expense">
        <input />
      </BottomSheet>,
    );

    expect(container).toBeEmptyDOMElement();
    expect(document.body).toContainElement(screen.getByRole('dialog'));
  });

  it('focuses the first input when it opens', async () => {
    render(<SheetHarness />);

    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));

    expect(screen.getByRole('textbox', { name: 'Amount' })).toHaveFocus();
  });

  it('focuses the dialog itself when it has no input', () => {
    render(
      <BottomSheet open onClose={() => {}} title="Delete account">
        <button type="button">Delete</button>
      </BottomSheet>,
    );

    expect(screen.getByRole('dialog', { name: 'Delete account' })).toHaveFocus();
  });

  describe('page scroll lock', () => {
    afterEach(() => {
      document.body.style.overflow = '';
    });

    it('locks the page scroll while open', () => {
      render(
        <BottomSheet open onClose={() => {}} title="Add expense">
          <input />
        </BottomSheet>,
      );

      expect(document.body.style.overflow).toBe('hidden');
    });

    it('does not touch the page scroll while closed', () => {
      document.body.style.overflow = 'scroll';
      render(
        <BottomSheet open={false} onClose={() => {}} title="Add expense">
          <input />
        </BottomSheet>,
      );

      expect(document.body.style.overflow).toBe('scroll');
    });

    it('puts back the previous overflow when it closes', async () => {
      document.body.style.overflow = 'scroll';
      render(<SheetHarness />);

      await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));
      expect(document.body.style.overflow).toBe('hidden');

      await userEvent.keyboard('{Escape}');
      expect(document.body.style.overflow).toBe('scroll');
    });

    it('puts back the previous overflow when it unmounts while open', () => {
      document.body.style.overflow = 'scroll';
      const { unmount } = render(
        <BottomSheet open onClose={() => {}} title="Add expense">
          <input />
        </BottomSheet>,
      );
      expect(document.body.style.overflow).toBe('hidden');

      unmount();

      expect(document.body.style.overflow).toBe('scroll');
    });

    it('leaves the page unstyled again when it started empty', async () => {
      render(<SheetHarness />);

      await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));
      await userEvent.keyboard('{Escape}');

      expect(document.body.style.overflow).toBe('');
    });
  });

  it('closes on Escape', async () => {
    const onClose = vi.fn();
    render(
      <BottomSheet open onClose={onClose} title="Add expense">
        <input />
      </BottomSheet>,
    );

    await userEvent.keyboard('{Escape}');

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on a tap on the backdrop but not on a tap inside the sheet', async () => {
    const onClose = vi.fn();
    render(
      <BottomSheet open onClose={onClose} title="Add expense">
        <input />
      </BottomSheet>,
    );

    await userEvent.click(screen.getByRole('textbox'));
    expect(onClose).not.toHaveBeenCalled();

    await userEvent.click(screen.getByTestId('sheet-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes from its Close button', async () => {
    const onClose = vi.fn();
    render(
      <BottomSheet open onClose={onClose} title="Add expense">
        <input />
      </BottomSheet>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps Tab inside the sheet, wrapping from the last control to the first and back', async () => {
    const user = userEvent.setup();
    render(<SheetHarness />);
    await user.click(screen.getByRole('button', { name: 'Add expense' }));

    screen.getByRole('button', { name: 'Save' }).focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();

    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus();
  });

  it('moves Tab through the controls in order', async () => {
    const user = userEvent.setup();
    render(<SheetHarness />);
    await user.click(screen.getByRole('button', { name: 'Add expense' }));

    await user.tab();
    expect(screen.getByRole('textbox', { name: 'Note' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus();
  });

  it('returns focus to the button that opened it when it closes', async () => {
    const user = userEvent.setup();
    render(<SheetHarness />);
    const opener = screen.getByRole('button', { name: 'Add expense' });
    await user.click(opener);
    expect(screen.getByRole('textbox', { name: 'Amount' })).toHaveFocus();

    await user.keyboard('{Escape}');

    expect(opener).toHaveFocus();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

function ToastButtons() {
  const toast = useToast();
  return (
    <>
      <button type="button" onClick={() => toast('Expense added')}>
        Add
      </button>
      <button type="button" onClick={() => toast('Marked paid')}>
        Pay
      </button>
      <button type="button" onClick={() => toast('Couldn’t save. Try again.', 'error')}>
        Fail
      </button>
    </>
  );
}

function renderToasts() {
  return render(
    <ToastProvider>
      <ToastButtons />
    </ToastProvider>,
  );
}

describe('Toast', () => {
  it('has an empty polite status region before any toast', () => {
    renderToasts();

    const region = screen.getByRole('status');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toBeEmptyDOMElement();
  });

  it('shows the message in the status region', async () => {
    renderToasts();

    await userEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(screen.getByRole('status')).toHaveTextContent('Expense added');
  });

  it('marks a success green and an error rose', async () => {
    renderToasts();

    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('status').querySelector('[data-tone]')).toHaveClass('bg-gain');

    await userEvent.click(screen.getByRole('button', { name: 'Fail' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Couldn’t save. Try again.'));
    await waitFor(() => expect(screen.getByRole('status').querySelectorAll('[data-tone]')).toHaveLength(1));
    expect(screen.getByRole('status').querySelector('[data-tone]')).toHaveClass('bg-loss');
  });

  it('hides the message after 2.5 seconds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    renderToasts();

    act(() => screen.getByRole('button', { name: 'Add' }).click());
    act(() => vi.advanceTimersByTime(2400));
    expect(screen.getByRole('status')).toHaveTextContent('Expense added');

    act(() => vi.advanceTimersByTime(100));
    vi.useRealTimers();
    await waitFor(() => expect(screen.getByRole('status')).toBeEmptyDOMElement());
  });

  it('replaces the current toast and gives the new one its full 2.5 seconds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    renderToasts();

    act(() => screen.getByRole('button', { name: 'Add' }).click());
    act(() => vi.advanceTimersByTime(2000));
    act(() => screen.getByRole('button', { name: 'Pay' }).click());
    act(() => vi.advanceTimersByTime(2000));

    expect(screen.getByRole('status')).toHaveTextContent('Marked paid');
    vi.useRealTimers();
    await waitFor(() => expect(screen.getByRole('status')).not.toHaveTextContent('Expense added'));
    expect(screen.getByRole('status')).toHaveTextContent('Marked paid');
  });

  it('throws when used outside ToastProvider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => renderHook(() => useToast())).toThrow('useToast must be used inside ToastProvider');
  });
});

describe('ChartTable', () => {
  it('is a table with a caption, a column head and a row per entry, its first cell naming the row', () => {
    render(
      <ChartTable
        caption="Spending in the last six months"
        head={['Month', 'Spent']}
        rows={[
          ['November 2026', '$5,475.00'],
          ['December 2026', '$1,284.00'],
        ]}
      />,
    );

    const table = screen.getByRole('table', { name: 'Spending in the last six months' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Month', 'Spent']);
    expect(within(table).getByRole('rowheader', { name: 'December 2026' })).toBeInTheDocument();
    expect(
      within(table)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['$5,475.00', '$1,284.00']);
  });

  it('is visually hidden, not hidden from a screen reader', () => {
    render(<ChartTable caption="Pace" head={['Day']} rows={[['1']]} />);

    expect(screen.getByRole('table').parentElement).toHaveClass('sr-only');
  });
});

describe('TileFrame title style', () => {
  const renderTile = (titleStyle?: 'label' | 'heading') =>
    render(
      <MemoryRouter>
        <TileFrame title="Where it went" tone="white" titleStyle={titleStyle}>
          Body
        </TileFrame>
      </MemoryRouter>,
    );

  it('draws the title as a small label by default', () => {
    renderTile();

    expect(screen.getByRole('heading', { name: 'Where it went' })).toHaveClass(
      'text-xs',
      'font-semibold',
      'text-ink/72',
    );
  });

  it('draws a heading title at 16 px and weight 800', () => {
    renderTile('heading');

    const heading = screen.getByRole('heading', { name: 'Where it went' });
    expect(heading).toHaveClass('text-base', 'font-extrabold');
    expect(heading).not.toHaveClass('text-xs');
  });
});

describe('TileFrame title', () => {
  it('is no link when it is hidden, even with a page to open', () => {
    render(
      <MemoryRouter>
        <TileFrame title="Your bills" to="/expenses/bills" hideTitle>
          Body
        </TileFrame>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Your bills' })).toHaveClass('sr-only');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('keeps clear of the note on its right', () => {
    render(
      <MemoryRouter>
        <TileFrame title="A long title for the bills of this month" to="/expenses" aside="12 of 12 paid">
          Body
        </TileFrame>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'A long title for the bills of this month' })).toHaveClass('pr-24');
  });

  it('leaves the full width to a title with no note', () => {
    render(
      <MemoryRouter>
        <TileFrame title="Spent this month">Body</TileFrame>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Spent this month' })).not.toHaveClass('pr-24');
  });
});
