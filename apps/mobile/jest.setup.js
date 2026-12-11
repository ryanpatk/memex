/* global jest */
// Jest setup for component tests (*.test.tsx). Native modules the tests
// touch are mocked here; everything else runs for real (core, React Query,
// the demo repository).
require('@shopify/flash-list/jestSetup');
// Reanimated 4's own mock boots its native runtime under the iOS preset, so
// this covers just what the app uses: views render, animations are instant.
jest.mock('react-native-reanimated', () => {
  const { View } = require('react-native');
  const layout = () => {
    const builder = { duration: () => builder, delay: () => builder, springify: () => builder, easing: () => builder, reduceMotion: () => builder };
    return builder;
  };
  return {
    __esModule: true,
    default: { View, createAnimatedComponent: (c) => c },
    useSharedValue: (value) => ({ value, get: () => value, set: () => {} }),
    useAnimatedStyle: () => ({}),
    useReducedMotion: () => false,
    cancelAnimation: () => {},
    withTiming: (v) => v,
    withSpring: (v) => v,
    Easing: { bezier: () => (t) => t },
    ReduceMotion: { System: 'system', Always: 'always', Never: 'never' },
    FadeIn: layout(),
    FadeOut: layout(),
    FadeInDown: layout(),
    FadeOutDown: layout(),
  };
});

jest.mock('react-native-worklets', () => ({ scheduleOnRN: (fn, ...args) => fn(...args) }));

// Sheets are swiped shut (cards/Sheet.tsx): the swipe itself is for a phone
jest.mock('react-native-gesture-handler', () => {
  const { View } = require('react-native');
  return { GestureDetector: ({ children }) => children, GestureHandlerRootView: View, useNativeGesture: () => ({}), usePanGesture: () => ({}) };
});

jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn(() => Promise.resolve()),
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

jest.mock('expo-web-browser', () => ({
  openBrowserAsync: jest.fn(() => Promise.resolve({ type: 'opened' })),
  WebBrowserPresentationStyle: { PAGE_SHEET: 'pageSheet' },
}));

// Screens use the router; tests read what they asked for from these mocks.
jest.mock('expo-router', () => {
  const React = require('react');
  const router = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), navigate: jest.fn(), setParams: jest.fn(), canGoBack: jest.fn(() => true) };
  let params = {};
  return {
    __esModule: true,
    useRouter: () => router,
    useLocalSearchParams: () => params,
    useFocusEffect: (effect) => React.useEffect(effect, [effect]),
    Stack: { Screen: () => null },
    __setParams: (next) => {
      params = next;
    },
    __router: router,
  };
});

// Icons are decoration here (every control has a text label); lucide ships ESM only.
jest.mock('lucide-react-native', () =>
  new Proxy({}, { get: (_target, name) => (name === '__esModule' ? true : () => null) }),
);

// The system date picker: a stand-in that reports a chosen day through the
// same callback, so tests can “pick” one with fireEvent(picker, 'valueChange', date).
jest.mock('@react-native-community/datetimepicker', () => {
  const { View } = require('react-native');
  const React = require('react');
  return {
    __esModule: true,
    default: ({ onValueChange, testID }) => React.createElement(View, { testID, onValueChange: (date) => onValueChange?.({ type: 'set' }, date) }),
  };
});

// Connectivity: the package's own mock (always online; tests drive the outbox directly).
jest.mock('@react-native-community/netinfo', () => require('@react-native-community/netinfo/jest/netinfo-mock.js'));

// AsyncStorage's documented Jest mock: screens that show the account button
// (Memory Cards' Cards and Spaces headers) reach the app's repository module,
// which imports AsyncStorage for the auth session.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
