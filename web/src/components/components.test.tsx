import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useKnitOnce } from '../lib/useKnitOnce';
import { BottomSheet } from './BottomSheet';
import { CheckRow } from './CheckRow';
import { RollingNumber } from './RollingNumber';
import { ToastProvider, useToast } from './Toast';
import { WovenBar } from './WovenBar';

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
    value: (media: string) =>
      fakeMediaQuery(media, () => media.includes('reduced-motion') && reduceMotion),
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
    const spoken = [...amount.children].filter(
      (child) => child.getAttribute('aria-hidden') !== 'true',
    );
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

describe('WovenBar', () => {
  function bar() {
    return screen.getByRole('progressbar', { name: 'Groceries' });
  }

  function segments() {
    return [...bar().querySelectorAll<HTMLElement>('[data-part="segment"]')];
  }

  it('is a labelled progress bar from 0 to 100', () => {
    render(<WovenBar spentMinor={10000} limitMinor={50000} knit={false} label="Groceries" />);

    expect(bar()).toHaveAttribute('aria-valuemin', '0');
    expect(bar()).toHaveAttribute('aria-valuemax', '100');
    expect(bar()).toHaveAttribute('aria-valuenow', '20');
    expect(bar()).toHaveAttribute('data-state', 'ok');
  });

  it('turns to the warning state at 84%', () => {
    render(<WovenBar spentMinor={42000} limitMinor={50000} knit={false} label="Groceries" />);

    expect(bar()).toHaveAttribute('data-state', 'warn');
    expect(bar()).toHaveAttribute('aria-valuenow', '84');
  });

  it('warns from exactly 80%', () => {
    render(<WovenBar spentMinor={40000} limitMinor={50000} knit={false} label="Groceries" />);

    expect(bar()).toHaveAttribute('data-state', 'warn');
    expect(bar()).toHaveAttribute('aria-valuenow', '80');
  });

  it('is over at 120% and clamps the value to 100', () => {
    render(<WovenBar spentMinor={60000} limitMinor={50000} knit={false} label="Groceries" />);

    expect(bar()).toHaveAttribute('data-state', 'over');
    expect(bar()).toHaveAttribute('aria-valuenow', '100');
  });

  it('clamps a spend ten times the limit to 100', () => {
    render(<WovenBar spentMinor={500000} limitMinor={50000} knit={false} label="Groceries" />);

    expect(bar()).toHaveAttribute('aria-valuenow', '100');
  });

  it('is ok and empty with no limit and nothing spent', () => {
    render(<WovenBar spentMinor={0} limitMinor={0} knit={false} label="Groceries" />);

    expect(bar()).toHaveAttribute('data-state', 'ok');
    expect(bar()).toHaveAttribute('aria-valuenow', '0');
  });

  it('is over with a zero limit once anything is spent', () => {
    render(<WovenBar spentMinor={100} limitMinor={0} knit={false} label="Groceries" />);

    expect(bar()).toHaveAttribute('data-state', 'over');
    expect(bar()).toHaveAttribute('aria-valuenow', '100');
  });

  it('stays at 0 when refunds make the spend negative', () => {
    render(<WovenBar spentMinor={-2500} limitMinor={50000} knit={false} label="Groceries" />);

    expect(bar()).toHaveAttribute('data-state', 'ok');
    expect(bar()).toHaveAttribute('aria-valuenow', '0');
  });

  it('weaves the fill from 12 segments that are all visible when not knitting', () => {
    render(<WovenBar spentMinor={42000} limitMinor={50000} knit={false} label="Groceries" />);

    expect(segments()).toHaveLength(12);
    segments().forEach((segment) => expect(segment.style.opacity).toBe('1'));
  });

  it('knits the segments in from left to right when asked', async () => {
    render(<WovenBar spentMinor={42000} limitMinor={50000} knit label="Groceries" />);
    const opacities = () => segments().map((segment) => Number(segment.style.opacity));

    // Nothing is woven yet. Motion parks a not-yet-started fade at 0.001 rather than 0.
    expect(Math.max(...opacities())).toBeLessThan(0.5);

    // However slow the machine, at no moment is a stitch further in than the one to its left.
    const outOfOrder: number[][] = [];
    // And the stitches really are staggered: at some moment the first is clearly ahead of the last.
    let staggered = false;
    await waitFor(
      () => {
        const now = opacities();
        if (now.some((opacity, i) => i > 0 && opacity > now[i - 1]!)) outOfOrder.push(now);
        if (now[0]! > now.at(-1)! + 0.05) staggered = true;
        expect(now.every((opacity) => opacity === 1)).toBe(true);
      },
      { timeout: 3000, interval: 10 },
    );
    expect(outOfOrder).toEqual([]);
    expect(staggered).toBe(true);
  });

  it('shows the segments at once under reduced motion even when asked to knit', () => {
    setReducedMotion(true);
    render(<WovenBar spentMinor={42000} limitMinor={50000} knit label="Groceries" />);

    segments().forEach((segment) => expect(segment.style.opacity).toBe('1'));
  });

  it.each([
    ['ok', 10000, 'bg-caspian'],
    ['warn', 42000, 'bg-saffron'],
    ['over', 60000, 'bg-pomegranate'],
  ])('colors every segment for the %s state', (_state, spent, color) => {
    render(<WovenBar spentMinor={spent} limitMinor={50000} knit={false} label="Groceries" />);

    expect(segments()).toHaveLength(12);
    segments().forEach((segment) => expect(segment).toHaveClass(color));
  });

  describe('knot', () => {
    function knot() {
      return bar().querySelector<HTMLElement>('[data-part="knot"]');
    }

    it('ends an over-limit bar when it is not knitting, already at full size', () => {
      render(<WovenBar spentMinor={56000} limitMinor={50000} knit={false} label="Groceries" />);

      expect(knot()).toBeInTheDocument();
      expect(knot()?.style.transform ?? '').not.toContain('scale(0');
    });

    it('springs in from nothing while knitting', () => {
      render(<WovenBar spentMinor={56000} limitMinor={50000} knit label="Groceries" />);

      expect(knot()?.style.transform).toContain('scale(0');
    });

    it.each([
      ['ok', 10000],
      ['warn', 42000],
    ])('is absent in the %s state', (_state, spent) => {
      render(<WovenBar spentMinor={spent} limitMinor={50000} knit={false} label="Groceries" />);

      expect(knot()).not.toBeInTheDocument();
    });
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
      render(<WovenBar spentMinor={spent} limitMinor={limit} knit={false} label="Groceries" />);

      expect(bar()).toHaveAttribute('aria-valuetext', text);
    });

    it('keeps the real percent in the text while the value stays clamped to 100', () => {
      render(<WovenBar spentMinor={56000} limitMinor={50000} knit={false} label="Groceries" />);

      expect(bar()).toHaveAttribute('aria-valuenow', '100');
      expect(bar()).toHaveAttribute('aria-valuetext', '112% used, over the limit');
    });
  });
});

describe('useKnitOnce', () => {
  afterEach(() => {
    window.sessionStorage.clear();
  });

  it('returns true the first time in a session and false after that', () => {
    const first = renderHook(() => useKnitOnce());
    expect(first.result.current).toBe(true);

    const second = renderHook(() => useKnitOnce());
    expect(second.result.current).toBe(false);
  });

  it('remembers the knit in sessionStorage under board.knitted', () => {
    renderHook(() => useKnitOnce());

    expect(window.sessionStorage.getItem('board.knitted')).not.toBeNull();
  });

  it('keeps returning true while the first board stays on screen', () => {
    const { result, rerender } = renderHook(() => useKnitOnce());

    rerender();

    expect(result.current).toBe(true);
  });

  it('returns false without crashing when sessionStorage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage disabled');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage disabled');
    });

    const { result } = renderHook(() => useKnitOnce());

    expect(result.current).toBe(false);
  });
});

/** WCAG relative luminance contrast of `foreground` at `alpha` over `background`, against `against`. */
function contrastOf(foreground: string, alpha: number, background: string, against: string) {
  const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const linear = (value: number) => {
    const unit = value / 255;
    return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  };
  const luminance = (rgb: number[]) =>
    0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
  const behind = channels(background);
  const blended = channels(foreground).map((value, at) => value * alpha + behind[at] * (1 - alpha));
  const [lighter, darker] = [luminance(blended), luminance(channels(against))].sort(
    (a, b) => b - a,
  );
  return (lighter + 0.05) / (darker + 0.05);
}

describe('CheckRow', () => {
  it('draws the unchecked box edge at 3:1 or more against surface and sea glass', () => {
    render(<CheckRow checked={false} onToggle={() => {}} label="Gym" />);
    const box = screen.getByRole('checkbox', { name: 'Gym' }).querySelector('span[aria-hidden]');

    // The only visible edge of the control (WCAG 1.4.11): the box is filled with surface, so the
    // border blends over surface, and the page behind it is surface or sea glass.
    const alpha = /(?:^|\s)border-caspian\/(\d+)(?:\s|$)/.exec(box?.className ?? '')?.[1];
    expect(alpha).toBeDefined();
    const edge = (against: string) =>
      contrastOf('#0E3B43', Number(alpha) / 100, '#F4F8F7', against);
    expect(edge('#F4F8F7')).toBeGreaterThanOrEqual(3);
    expect(edge('#DCEBE8')).toBeGreaterThanOrEqual(3);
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
    render(
      <CheckRow
        checked={false}
        onToggle={() => {}}
        label="Internet"
        tag="from Dec 7"
        meta="$25.00"
      />,
    );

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

    expect(() => renderHook(() => useToast())).toThrow(
      'useToast must be used inside ToastProvider',
    );
  });
});
