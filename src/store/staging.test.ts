import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from './index';
import { readStaged, writeStaged, STAGED_STORAGE_KEY } from './stagingStorage';

const memory = () => {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    map,
  };
};

const reset = () => useAppStore.getState().clearItemSelection();

describe('the staging store', () => {
  beforeEach(reset);

  it('opens the tray on the first item staged, keeps the user’s choice after', () => {
    const s = useAppStore.getState();
    s.toggleItemSelection('link:a');
    expect(useAppStore.getState().trayOpen).toBe(true);
    useAppStore.getState().setTrayOpen(false);
    useAppStore.getState().toggleItemSelection('link:b');
    expect(useAppStore.getState().trayOpen).toBe(false);
    expect(useAppStore.getState().selectedItemKeys).toEqual(['link:a', 'link:b']);
  });

  it('a drop stages after what’s there, once', () => {
    useAppStore.getState().stageItems(['link:a', 'note:n']);
    useAppStore.getState().stageItems(['link:a', 'link:c', 'link:temp-1']);
    expect(useAppStore.getState().selectedItemKeys).toEqual(['link:a', 'note:n', 'link:c']);
  });

  it('leaving selection mode keeps what’s staged; Clear empties and shuts the tray', () => {
    const s = useAppStore.getState();
    s.setSelectionMode(true);
    s.stageItems(['link:a', 'link:b']);
    useAppStore.getState().setSelectionMode(false);
    expect(useAppStore.getState().selectedItemKeys).toEqual(['link:a', 'link:b']);
    useAppStore.getState().setTrayTargetDeckId('d1');
    useAppStore.getState().clearItemSelection();
    const after = useAppStore.getState();
    expect(after.selectedItemKeys).toEqual([]);
    expect(after.trayOpen).toBe(false);
    expect(after.selectionMode).toBe(false);
    expect(after.trayTargetDeckId).toBeNull();
  });

  it('removing the last item shuts the tray', () => {
    useAppStore.getState().stageItems(['link:a']);
    useAppStore.getState().unstageItems(['link:a']);
    expect(useAppStore.getState().trayOpen).toBe(false);
  });

  it('reorders', () => {
    useAppStore.getState().stageItems(['link:a', 'link:b', 'link:c']);
    useAppStore.getState().moveStagedItem(2, 0);
    expect(useAppStore.getState().selectedItemKeys).toEqual(['link:c', 'link:a', 'link:b']);
  });
});

describe('the staging storage', () => {
  it('round-trips through session storage and forgets an empty tray', () => {
    const store = memory();
    writeStaged({ keys: ['link:a'], open: true }, store);
    expect(readStaged(store)).toEqual({ keys: ['link:a'], open: true });
    writeStaged({ keys: [], open: false }, store);
    expect(store.map.has(STAGED_STORAGE_KEY)).toBe(false);
  });

  it('survives storage that throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    expect(readStaged(broken)).toEqual({ keys: [], open: false });
    expect(() => writeStaged({ keys: ['link:a'], open: true }, broken)).not.toThrow();
  });
});
