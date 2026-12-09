import { useMutation } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from './api';
import { useFormErrors } from './useFormErrors';
import { createQueryClient } from './queryClient';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

function setup() {
  let settle!: (outcome: 'ok' | Error) => void;
  const request = () =>
    new Promise<string>((resolve, reject) => {
      settle = (outcome) => (outcome === 'ok' ? resolve('saved') : reject(outcome));
    });
  const client = createQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return {
    settle: (outcome: 'ok' | Error) => settle(outcome),
    ...renderHook(
      () => {
        const save = useMutation({ mutationFn: request });
        return { save, errors: useFormErrors(save, ['name']) };
      },
      { wrapper },
    ),
  };
}

describe('useFormErrors', () => {
  it('keeps a save that is in flight when the person types, so its callbacks still run', async () => {
    const { result, settle } = setup();
    const onSuccess = vi.fn();
    act(() => result.current.save.mutate(undefined, { onSuccess }));
    await waitFor(() => expect(result.current.save.isPending).toBe(true));

    act(() => result.current.errors.changed('name'));
    expect(result.current.save.isPending).toBe(true);
    await act(async () => settle('ok'));

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
  });

  it('shows the failure of a save that was typed over while in flight', async () => {
    const { result, settle } = setup();
    act(() => result.current.save.mutate(undefined));
    await waitFor(() => expect(result.current.save.isPending).toBe(true));

    act(() => result.current.errors.changed('name'));
    await act(async () => settle(new ApiError(500, 'internal')));

    await waitFor(() => expect(result.current.errors.general).toBe('Couldn’t save. Try again.'));
  });

  it('clears an old failure when the person types after it', async () => {
    const { result, settle } = setup();
    act(() => result.current.save.mutate(undefined));
    await waitFor(() => expect(result.current.save.isPending).toBe(true));
    await act(async () => settle(new ApiError(500, 'internal')));
    await waitFor(() => expect(result.current.errors.general).not.toBeNull());

    act(() => result.current.errors.changed('name'));

    await waitFor(() => expect(result.current.errors.general).toBeNull());
  });
});
