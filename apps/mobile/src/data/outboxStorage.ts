import type { OutboxStorage } from '@memex/core';
import { FIXTURE_MODE } from './config';
import { encryptedStorage } from './repository';

/*
 * Saves waiting for a connection, kept on the phone the way the session is:
 * encrypted with a fresh key per write (key in the keychain, ciphertext in
 * AsyncStorage; see auth/encryptedStorage.ts). Demo data keeps its own queue.
 */
const kept = (name: string): OutboxStorage => {
  const key = FIXTURE_MODE === 'off' ? name : `${name}-demo`;
  return {
    read: async () => (await encryptedStorage.getItem(key)) ?? null,
    write: async (value) => {
      await encryptedStorage.setItem(key, value);
    },
  };
};

export const outboxStorage = kept('outbox');
/** Edits waiting to be sent (changes.ts). */
export const changesStorage = kept('changes');
