import { Component, useEffect, useState, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text as RNText, View, useWindowDimensions } from 'react-native';
import { GestureDetector, GestureHandlerRootView, useNativeGesture, usePanGesture } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { TEXT_SCALE } from '../theme/cards';
import { EASE_SHEET, MOTION } from '../ui/motion';
import { useCards } from './useCards';

/*
 * The bottom sheet (s07, s11; m03 Due, m05 Save something, m07 Account): a
 * dimmed scrim you tap to close, then paper with 36px top corners, a grab
 * handle, the title in h2 and an optional control on its right. It slides up
 * over a fading scrim and back down when it closes; swipe it down to close
 * it, and catch it on its way and it stops under the finger. With Reduce
 * Motion it fades. Keyboard-aware, and never taller than the room above the
 * keyboard: what doesn't fit scrolls under the title, and `footer` (Save)
 * stays in view.
 */

/** Let go faster than this (pt/s) and it closes, however far it got… */
const FLICK = 500;
/** …or past this much of its height, however slowly. */
const FAR = 0.3;

/** Stops changing when it stops being `live`: what a sheet showed, while it slides away. */
class Kept extends Component<{ live: boolean; children: ReactNode }> {
  shouldComponentUpdate(next: { live: boolean }) {
    return next.live;
  }
  render() {
    return this.props.children;
  }
}

export const Sheet = ({
  open,
  onClose,
  title,
  right,
  children,
  footer,
  closeLabel = 'Close',
  testID,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Beside the title (Cancel, a toggle group). */
  right?: ReactNode;
  children: ReactNode;
  /** Under the content, always in view (the sheet's main button). */
  footer?: ReactNode;
  /** The scrim's VoiceOver label. */
  closeLabel?: string;
  testID?: string;
}) => {
  const c = useCards();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { height: windowHeight } = useWindowDimensions();

  // It stays, as it was, until it has slid away
  const [present, setPresent] = useState(open);
  if (open && !present) setPresent(true);

  /** How far down it is: 0 open, `height` gone. */
  const y = useSharedValue(windowHeight);
  const height = useSharedValue(windowHeight);
  useEffect(() => {
    y.set(withTiming(open ? 0 : height.get(), { duration: open ? MOTION.sheetIn : MOTION.sheetOut, easing: EASE_SHEET }));
    if (open) return;
    Keyboard.dismiss();
    const gone = setTimeout(() => setPresent(false), MOTION.sheetOut);
    return () => clearTimeout(gone);
  }, [height, open, y]);

  const away = useAnimatedStyle(() => (reduced ? { opacity: 1 - y.get() / height.get() } : { transform: [{ translateY: y.get() }] }));
  const dim = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - y.get() / height.get()) }));

  /* ---------- Swipe down to close ---------- */

  const from = useSharedValue(0);
  const scrolled = useSharedValue(0);
  const closing = useSharedValue(false);
  const scroll = useNativeGesture({});
  const pan = usePanGesture({
    enabled: open,
    // Down, and more down than sideways
    activeOffsetY: 10,
    failOffsetX: [-24, 24],
    simultaneousWith: scroll,
    onTouchesDown: () => {
      'worklet';
      closing.set(false);
      cancelAnimation(y);
    },
    onActivate: (event) => {
      'worklet';
      from.set(y.get() - event.translationY);
    },
    onUpdate: (event) => {
      'worklet';
      // What's in it scrolls back to its top first
      if (scrolled.get() > 0) from.set(-event.translationY);
      else y.set(Math.max(0, from.get() + event.translationY));
    },
    onDeactivate: (event) => {
      'worklet';
      const flickedUp = event.velocityY < -FLICK;
      closing.set(y.get() > 0 && !flickedUp && (event.velocityY > FLICK || y.get() > height.get() * FAR));
      if (closing.get()) scheduleOnRN(onClose);
    },
    onFinalize: () => {
      'worklet';
      if (!closing.get()) y.set(withTiming(0, { duration: MOTION.sheetIn, easing: EASE_SHEET }));
    },
  });

  // Over the keyboard there's no home indicator to clear: the room goes to the content
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const subs = [Keyboard.addListener('keyboardWillShow', () => setTyping(true)), Keyboard.addListener('keyboardWillHide', () => setTyping(false))];
    return () => subs.forEach((s) => s.remove());
  }, []);
  return (
    <Modal visible={present} transparent animationType="none" onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.fill}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.root}>
          <Animated.View style={[StyleSheet.absoluteFill, dim]}>
            <Pressable style={[styles.fill, { backgroundColor: c.extra.scrim }]} onPress={onClose} accessibilityRole="button" accessibilityLabel={closeLabel} />
          </Animated.View>
          <GestureDetector gesture={pan}>
            <Animated.View
              style={[styles.sheet, { backgroundColor: c.colors.paper, marginTop: insets.top + 8, paddingBottom: typing ? 16 : insets.bottom + 24 }, away]}
              onLayout={(event) => height.set(event.nativeEvent.layout.height)}
              accessibilityViewIsModal
              // VoiceOver's escape gesture closes it (the scrim is outside the modal view)
              onAccessibilityEscape={onClose}
              testID={testID}
            >
              <Kept live={open}>
              <View style={[styles.grab, { backgroundColor: c.colors.line }]} />
              <View style={styles.head}>
                <RNText
                  style={[c.type.h2, styles.title, { color: c.colors.ink }]}
                  accessibilityRole="header"
                  numberOfLines={2}
                  maxFontSizeMultiplier={TEXT_SCALE.display}
                >
                  {title}
                </RNText>
                {right}
              </View>
              <GestureDetector gesture={scroll}>
                <ScrollView
                  style={styles.scroll}
                  contentContainerStyle={styles.content}
                  bounces={false}
                  keyboardShouldPersistTaps="handled"
                  scrollEventThrottle={16}
                  onScroll={(event) => scrolled.set(event.nativeEvent.contentOffset.y)}
                >
                  {children}
                </ScrollView>
              </GestureDetector>
              {footer}
              </Kept>
            </Animated.View>
          </GestureDetector>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  fill: { flex: 1 },
  root: { flex: 1, justifyContent: 'flex-end' },
  sheet: { flexShrink: 1, borderTopLeftRadius: 36, borderTopRightRadius: 36, paddingHorizontal: 24, paddingTop: 16, gap: 16 },
  grab: { width: 48, height: 6, borderRadius: 3, alignSelf: 'center', marginBottom: 8 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { flexShrink: 1 },
  // Edge to edge, with room below, so the pills' shadows aren't clipped
  scroll: { flexGrow: 0, flexShrink: 1, marginHorizontal: -24, marginBottom: -12 },
  content: { gap: 16, paddingHorizontal: 24, paddingBottom: 12 },
});
