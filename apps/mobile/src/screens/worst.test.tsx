import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ComponentProps } from 'react';
import { act, screen, within } from '@testing-library/react-native';
import { CardsTabBar } from '../cards/CardsTabBar';
import { createFixtureRepository } from '../data/fixtures/fixtureRepository';
import { NOW, renderWithData } from '../testing/render';
import JournalScreen from '../app/(tabs)/index';
import LibraryScreen from '../app/(tabs)/library';
import SpacesScreen from '../app/(tabs)/spaces';
import InboxScreen from '../app/(tabs)/inbox';
import TasksScreen from '../app/tasks';

/*
 * The worst data a real account could hold (core's worstData): every tab
 * still renders it, and what would be lost in a long name isn't.
 */

const flush = () =>
  act(async () => {
    for (let i = 0; i < 20; i += 1) {
      jest.advanceTimersByTime(1);
      await new Promise((resolve) => setImmediate(resolve));
    }
  });

beforeEach(() => {
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
});
afterEach(async () => {
  await flush();
  jest.useRealTimers();
});

const show = async (ui: Parameters<typeof renderWithData>[0]) => {
  await renderWithData(ui, createFixtureRepository({ worst: true }));
  await flush();
};

describe('the worst data', () => {
  it.each([
    ['Journal', <JournalScreen key="j" />],
    ['Cards', <LibraryScreen key="c" />],
    ['Spaces', <SpacesScreen key="s" />],
    ['Inbox', <InboxScreen key="i" />],
    ['Tasks', <TasksScreen key="t" />],
  ])('%s shows it', async (name, ui) => {
    await show(ui);
    expect(screen.getAllByLabelText(name).length).toBeGreaterThan(0);
    expect(screen.queryByText(/undefined|NaN/)).toBeNull();
  });

  it('says how many more spaces a card is in, apart from the long name of the first', async () => {
    await show(<LibraryScreen />);
    expect(screen.getByText('+13')).toBeTruthy();
  });

  it('names a task with a blank title', async () => {
    await show(<TasksScreen />);
    expect(screen.getAllByText('Untitled task').length).toBeGreaterThan(0);
  });

  it('caps the Inbox count on the tab at 99+, and says the real one', async () => {
    const props = {
      state: { index: 0, routes: [{ key: 'j', name: 'index' }, { key: 'i', name: 'inbox' }] },
      navigateToTab: () => {},
      insets: { top: 0, bottom: 34, left: 0, right: 0 },
    } as unknown as ComponentProps<typeof CardsTabBar>;
    await renderWithData(<CardsTabBar {...props} waiting={143} />);
    expect(within(screen.getByLabelText('Inbox, 143 waiting')).getByText('99+')).toBeTruthy();
  });
});
