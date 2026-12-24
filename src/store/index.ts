import { create } from 'zustand';
import { subscribeWithSelector, persist } from 'zustand/middleware';
import { useMemo } from 'react';
import { Project, Link, moveStaged, stageKeys, unstageKeys, toggleStaged } from '@memex/core';
import { readStaged, writeStaged } from './stagingStorage';

interface AppState {
  // Projects
  projects: Project[];
  currentProject: Project | null;

  // Links
  links: Link[];

  // UI State
  searchQuery: string;
  selectedProjectIds: string[];
  selectedLinkIds: string[];

  // The Staging Tray (docs/staging-tray.md): the selection *is* what's staged.
  // Keys are `${type}:${id}`, in tray order. Kept in this session's storage
  // (stagingStorage.ts) until made into a deck, added to one, or cleared, so
  // it survives scrolling, searching, filtering and visiting a deck.
  /** Plain clicks and taps toggle staging (⌘/Shift-click, a long press, Select cards); Esc leaves it, keeping what's staged. */
  selectionMode: boolean;
  selectedItemKeys: string[];
  setSelectionMode: (on: boolean) => void;
  toggleItemSelection: (key: string) => void;
  /** Replace the selection (range select, select all). */
  setItemSelection: (keys: string[]) => void;
  /** Add keys after what's staged (a drop on the tray). */
  stageItems: (keys: string[]) => void;
  unstageItems: (keys: string[]) => void;
  moveStagedItem: (from: number, to: number) => void;
  /** Empty the tray (Clear, or after a deck was made from it). */
  clearItemSelection: () => void;
  /** The tray is open (a computer's right-hand panel); false: collapsed to its count. Opens on the first item staged. */
  trayOpen: boolean;
  setTrayOpen: (open: boolean) => void;
  /** A deck to offer first in the tray (a deck's “Add cards”). Not persisted. */
  trayTargetDeckId: string | null;
  setTrayTargetDeckId: (id: string | null) => void;
  /** Deletes what's staged, with Undo: the page that can (Everything) sets it while it's mounted. Not persisted. */
  stagedDelete: (() => void) | null;
  setStagedDelete: (run: (() => void) | null) => void;

  // An item drag in progress (utils/itemDrag.ts): the keys it carries, so
  // space pills can show themselves as drop targets. Not persisted.
  itemDrag: { keys: string[] } | null;
  setItemDrag: (drag: { keys: string[] } | null) => void;

  /** The Edit spaces sheet (docs/spaces-row.md), opened from More and Settings. */
  editSpacesOpen: boolean;
  setEditSpacesOpen: (open: boolean) => void;
  /** How many spaces the last measured pill row fit (Edit spaces draws its “In More” line there). */
  spaceRowFit: number | null;
  setSpaceRowFit: (fit: number) => void;

  // Actions
  setProjects: (projects: Project[]) => void;
  setCurrentProject: (project: Project | null) => void;
  addProject: (project: Project) => void;
  updateProject: (id: string, updates: Partial<Project>) => void;
  removeProject: (id: string) => void;

  setLinks: (links: Link[]) => void;
  addLink: (link: Link) => void;
  updateLink: (id: string, updates: Partial<Link>) => void;
  removeLink: (id: string) => void;

  setSearchQuery: (query: string) => void;
  setSelectedProjectIds: (ids: string[]) => void;
  toggleProject: (projectId: string) => void;
  clearSelectedProjects: () => void;
  setSelectedLinkIds: (ids: string[]) => void;
  toggleLinkSelection: (linkId: string) => void;
  clearSelectedLinks: () => void;
}

const initialStaged = readStaged();

/** The next staged keys; the tray opens when the first arrives and shuts when the last goes. */
const withStaged = (state: AppState, keys: string[]): Partial<AppState> => {
  if (keys.length === state.selectedItemKeys.length && keys.every((key, i) => key === state.selectedItemKeys[i])) return {};
  const trayOpen = keys.length === 0 ? false : state.selectedItemKeys.length === 0 ? true : state.trayOpen;
  return { selectedItemKeys: keys, trayOpen };
};

export const useAppStore = create<AppState>()(
  persist(
    subscribeWithSelector((set) => ({
      // Initial state
      projects: [],
      currentProject: null,
      links: [],
      searchQuery: '',
      selectedProjectIds: [],
      selectedLinkIds: [],
      selectionMode: false,
      selectedItemKeys: initialStaged.keys,
      trayOpen: initialStaged.open,
      trayTargetDeckId: null,

      // Staging actions (the first item staged opens the tray)
      setSelectionMode: (on) => set((state) => (state.selectionMode === on ? state : { selectionMode: on })),
      toggleItemSelection: (key) => set((state) => withStaged(state, toggleStaged(state.selectedItemKeys, key))),
      setItemSelection: (keys) => set((state) => withStaged(state, stageKeys([], keys))),
      stageItems: (keys) => set((state) => withStaged(state, stageKeys(state.selectedItemKeys, keys))),
      unstageItems: (keys) => set((state) => withStaged(state, unstageKeys(state.selectedItemKeys, keys))),
      moveStagedItem: (from, to) => set((state) => ({ selectedItemKeys: moveStaged(state.selectedItemKeys, from, to) })),
      clearItemSelection: () => set({ selectedItemKeys: [], selectionMode: false, trayOpen: false, trayTargetDeckId: null }),
      setTrayOpen: (open) => set((state) => (state.trayOpen === open ? state : { trayOpen: open })),
      setTrayTargetDeckId: (id) => set({ trayTargetDeckId: id }),
      stagedDelete: null,
      setStagedDelete: (run) => set({ stagedDelete: run }),
      itemDrag: null,
      setItemDrag: (drag) => set({ itemDrag: drag }),
      editSpacesOpen: false,
      setEditSpacesOpen: (open) => set({ editSpacesOpen: open }),
      spaceRowFit: null,
      setSpaceRowFit: (fit) => set((state) => (state.spaceRowFit === fit ? state : { spaceRowFit: fit })),

      // Project actions
      setProjects: (projects) => set({ projects }),
      setCurrentProject: (project) => set({ currentProject: project }),
      addProject: (project) =>
        set((state) => ({
          projects: [project, ...state.projects],
        })),
      updateProject: (id, updates) =>
        set((state) => ({
          projects: state.projects.map((p) =>
            p.id === id ? { ...p, ...updates } : p,
          ),
          currentProject:
            state.currentProject?.id === id
              ? { ...state.currentProject, ...updates }
              : state.currentProject,
        })),
      removeProject: (id) =>
        set((state) => ({
          projects: state.projects.filter((p) => p.id !== id),
          currentProject:
            state.currentProject?.id === id ? null : state.currentProject,
        })),

      // Link actions
      setLinks: (links) => set({ links }),
      addLink: (link) =>
        set((state) => ({
          links: [link, ...state.links],
        })),
      updateLink: (id, updates) =>
        set((state) => ({
          links: state.links.map((l) =>
            l.id === id ? { ...l, ...updates } : l,
          ),
        })),
      removeLink: (id) =>
        set((state) => ({
          links: state.links.filter((l) => l.id !== id),
        })),

      // UI actions
      setSearchQuery: (query) => set({ searchQuery: query }),
      setSelectedProjectIds: (ids) => set({ selectedProjectIds: ids }),
      toggleProject: (projectId) =>
        set((state) => {
          if (state.selectedProjectIds.includes(projectId)) {
            return {
              selectedProjectIds: state.selectedProjectIds.filter(
                (id) => id !== projectId,
              ),
            };
          } else {
            return {
              selectedProjectIds: [...state.selectedProjectIds, projectId],
            };
          }
        }),
      clearSelectedProjects: () => set({ selectedProjectIds: [] }),
      setSelectedLinkIds: (ids) => set({ selectedLinkIds: ids }),
      toggleLinkSelection: (linkId) =>
        set((state) => {
          if (state.selectedLinkIds.includes(linkId)) {
            return {
              selectedLinkIds: state.selectedLinkIds.filter(
                (id) => id !== linkId,
              ),
            };
          } else {
            return {
              selectedLinkIds: [...state.selectedLinkIds, linkId],
            };
          }
        }),
      clearSelectedLinks: () => set({ selectedLinkIds: [] }),
    })),
    {
      name: 'ex-p02-storage',
      // Only persist selectedProjectIds and searchQuery, not the full projects/links arrays
      partialize: (state) => ({
        selectedProjectIds: state.selectedProjectIds,
        searchQuery: state.searchQuery,
      }),
    },
  ),
);

// What's staged is kept for this session (stagingStorage.ts)
useAppStore.subscribe(
  (state) => [state.selectedItemKeys, state.trayOpen] as const,
  ([keys, open]) => writeStaged({ keys, open }),
  { equalityFn: (a, b) => a[0] === b[0] && a[1] === b[1] },
);

// Selectors

export const useStarredProjects = () => {
  const projects = useAppStore((state) => state.projects);
  return useMemo(
    () =>
      projects
        .filter((p) => p.is_starred)
        .sort(
          (a, b) =>
            new Date(b.last_modified).getTime() -
            new Date(a.last_modified).getTime(),
        ),
    [projects],
  );
};

export const useUnstarredProjects = () => {
  const projects = useAppStore((state) => state.projects);
  return useMemo(
    () =>
      projects
        .filter((p) => !p.is_starred)
        .sort(
          (a, b) =>
            new Date(b.last_modified).getTime() -
            new Date(a.last_modified).getTime(),
        ),
    [projects],
  );
};
