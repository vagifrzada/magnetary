import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOTE_SAVE_DELAY_MS, NoteEditor } from './NoteEditor';

const note = () => screen.getByRole('textbox', { name: 'Note' });

function setVisibility(state: 'hidden' | 'visible') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('NoteEditor', () => {
  it('opens on Write for an empty note and on Preview for a saved one', () => {
    const { unmount } = render(<NoteEditor saved="" onSave={() => {}} />);

    expect(screen.getByRole('tablist', { name: 'Write or preview' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Write' })).toHaveAttribute('aria-selected', 'true');
    expect(note()).toHaveValue('');
    unmount();

    render(<NoteEditor saved="**Ask** about the parcel" onSave={() => {}} />);

    expect(screen.getByRole('tab', { name: 'Preview' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('textbox', { name: 'Note' })).not.toBeInTheDocument();
  });

  it('shows the rendered note under Preview, or Nothing to preview yet.', async () => {
    const user = userEvent.setup();
    render(<NoteEditor saved="" onSave={() => {}} />);

    await user.click(screen.getByRole('tab', { name: 'Preview' }));
    expect(screen.getByText('Nothing to preview yet.')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Write' }));
    await user.type(note(), '**Buy** milk');
    await user.click(screen.getByRole('tab', { name: 'Preview' }));

    expect(screen.getByText('Buy').tagName).toBe('STRONG');
    expect(screen.queryByText('Nothing to preview yet.')).not.toBeInTheDocument();
  });

  it('keeps what was typed when switching to Preview and back, and focuses the field on Write', async () => {
    const user = userEvent.setup();
    render(<NoteEditor saved="" onSave={() => {}} />);
    await user.type(note(), 'Call Murad');

    await user.click(screen.getByRole('tab', { name: 'Preview' }));
    expect(screen.getByText('Call Murad')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Write' }));

    expect(note()).toHaveValue('Call Murad');
    expect(note()).toHaveFocus();
  });

  it('uses the label and placeholder it is given', () => {
    render(<NoteEditor saved="" label="Month note" placeholder="Anything for the month" onSave={() => {}} />);

    expect(screen.getByRole('textbox', { name: 'Month note' })).toHaveAttribute(
      'placeholder',
      'Anything for the month',
    );
  });

  it('moves between the tabs with the arrow keys', async () => {
    const user = userEvent.setup();
    render(<NoteEditor saved="" onSave={() => {}} />);
    screen.getByRole('tab', { name: 'Write' }).focus();

    await user.keyboard('{ArrowRight}');

    expect(screen.getByRole('tab', { name: 'Preview' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Preview' })).toHaveFocus();
  });

  it('leaves focus on the tab when an arrow key moves to Write', async () => {
    const user = userEvent.setup();
    render(<NoteEditor saved="Ask" onSave={() => {}} />);
    screen.getByRole('tab', { name: 'Preview' }).focus();

    await user.keyboard('{ArrowLeft}');

    expect(screen.getByRole('tab', { name: 'Write' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Write' })).toHaveFocus();
    expect(note()).not.toHaveFocus();
  });

  it('does not take focus later when the active Write tab is clicked again', async () => {
    const user = userEvent.setup();
    render(<NoteEditor saved="" onSave={() => {}} />);

    await user.click(screen.getByRole('tab', { name: 'Write' }));
    fireEvent.change(note(), { target: { value: 'Call' } });

    expect(screen.getByRole('tab', { name: 'Write' })).toHaveFocus();
    expect(note()).not.toHaveFocus();
  });

  describe('saving', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('saves once typing pauses for 600 ms, and on leaving with a save waiting', async () => {
      const onSave = vi.fn();
      const { unmount } = render(<NoteEditor saved="Ask" onSave={onSave} />);
      fireEvent.click(screen.getByRole('tab', { name: 'Write' }));

      fireEvent.change(note(), { target: { value: 'Ask about' } });
      await act(() => vi.advanceTimersByTimeAsync(400));
      fireEvent.change(note(), { target: { value: 'Ask about the parcel' } });
      await act(() => vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS - 1));
      expect(onSave).not.toHaveBeenCalled();

      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave).toHaveBeenCalledWith('Ask about the parcel');
      await act(() => vi.advanceTimersByTimeAsync(2000));
      expect(onSave).toHaveBeenCalledTimes(1);

      fireEvent.change(note(), { target: { value: 'Call Murad' } });
      await act(() => vi.advanceTimersByTimeAsync(100));
      unmount();

      expect(onSave).toHaveBeenCalledTimes(2);
      expect(onSave).toHaveBeenLastCalledWith('Call Murad');
      await act(() => vi.advanceTimersByTimeAsync(2000));
      expect(onSave).toHaveBeenCalledTimes(2);
    });

    describe.each([
      ['the page is hidden', () => setVisibility('hidden')],
      ['the page is left', () => window.dispatchEvent(new Event('pagehide'))],
    ])('when %s', (_name, leave) => {
      afterEach(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
      });

      it('sends a waiting save at once, once, marked keepalive so the request outlives the page', async () => {
        const onSave = vi.fn();
        render(<NoteEditor saved="" onSave={onSave} />);
        fireEvent.change(note(), { target: { value: 'Call Murad' } });
        await act(() => vi.advanceTimersByTimeAsync(100));

        act(leave);

        expect(onSave).toHaveBeenCalledTimes(1);
        expect(onSave).toHaveBeenCalledWith('Call Murad', { keepalive: true });
        await act(() => vi.advanceTimersByTimeAsync(2000));
        expect(onSave).toHaveBeenCalledTimes(1);
      });

      it('sends nothing when no save is waiting', () => {
        const onSave = vi.fn();
        render(<NoteEditor saved="Ask" onSave={onSave} />);

        act(leave);

        expect(onSave).not.toHaveBeenCalled();
      });
    });

    it('keeps a waiting save when the page becomes visible again', async () => {
      const onSave = vi.fn();
      render(<NoteEditor saved="" onSave={onSave} />);
      fireEvent.change(note(), { target: { value: 'Call' } });

      act(() => setVisibility('visible'));
      expect(onSave).not.toHaveBeenCalled();
      await act(() => vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS));

      expect(onSave).toHaveBeenCalledWith('Call');
    });

    it('does not save on leaving when nothing was typed', () => {
      const onSave = vi.fn();
      const { unmount } = render(<NoteEditor saved="Ask" onSave={onSave} />);

      unmount();

      expect(onSave).not.toHaveBeenCalled();
    });

    it('calls the latest onSave', async () => {
      const first = vi.fn();
      const second = vi.fn();
      const { rerender } = render(<NoteEditor saved="" onSave={first} />);
      fireEvent.change(note(), { target: { value: 'Call' } });

      rerender(<NoteEditor saved="" onSave={second} />);
      await act(() => vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS));

      expect(first).not.toHaveBeenCalled();
      expect(second).toHaveBeenCalledWith('Call');
    });

    it('saves what was typed even when the owner has switched to Preview', async () => {
      const onSave = vi.fn();
      render(<NoteEditor saved="" onSave={onSave} />);
      fireEvent.change(note(), { target: { value: 'Call' } });

      fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
      await act(() => vi.advanceTimersByTimeAsync(NOTE_SAVE_DELAY_MS));

      expect(onSave).toHaveBeenCalledWith('Call');
    });
  });
});

it('shows a note saved on another device, but never over text still being typed', async () => {
  const { rerender } = render(<NoteEditor saved="Old" onSave={() => undefined} />);
  rerender(<NoteEditor saved="From the phone" onSave={() => undefined} />);
  expect(screen.getByText('From the phone')).toBeInTheDocument();

  await userEvent.click(screen.getByRole('tab', { name: 'Write' }));
  await userEvent.type(screen.getByRole('textbox'), '!');
  rerender(<NoteEditor saved="Again" onSave={() => undefined} />);
  expect(screen.getByRole('textbox')).toHaveValue('From the phone!');
});
