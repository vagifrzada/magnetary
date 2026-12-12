import { containsSecret } from '@magnetary/shared';
import { useState } from 'react';

/** What a field shows when a private key or seed phrase was typed or pasted into it. */
export const SECRET_ERROR =
  'That looks like a private key or seed phrase. Never share it. Paste the public address instead.';

/**
 * A wallet label that never holds a secret. A value with a private key or seed phrase in it empties the field and
 * sets `refused`, which lasts until the next change that is not a secret, so the phrase is never kept in state, shown
 * or sent. The label is stored and shown on the board, so it needs the guard the address field has.
 */
export function useWalletLabel(initial = '') {
  const [label, setLabel] = useState(initial);
  const [refused, setRefused] = useState(false);

  function change(value: string) {
    const secret = containsSecret(value);
    setLabel(secret ? '' : value);
    setRefused(secret);
  }

  return { label, refused, change };
}
