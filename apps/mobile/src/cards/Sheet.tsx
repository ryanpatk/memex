import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text as RNText, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TEXT_SCALE } from '../theme/cards';
import { EASE_SHEET, MOTION } from '../ui/motion';
import { useCards } from './useCards';

/*
 * The bottom sheet (s07, s11; m03 Due, m05 Save something, m07 Account): a
 * dimmed scrim you tap to close, then paper with 36px top corners, a grab
 * handle, the title in h2 and an optional control on its right. The scrim
 * fades where it is while the sheet slides up (faster on the way out); with
 * Reduce Motion both just fade. Keyboard-aware, and never taller than the
 * room above the keyboard: what doesn't fit scrolls under the title, and
 * `footer` (Save) stays in view.
 */

/** How far the sheet slides. Less than its height is plenty: it's fading too. */
const TRAVEL = 400;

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
  const y = useSharedValue(TRAVEL);
  useEffect(() => {
    y.set(withTiming(open ? 0 : TRAVEL, { duration: open ? MOTION.sheetIn : MOTION.sheetOut, easing: EASE_SHEET }));
  }, [open, y]);
  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: reduced ? 0 : y.get() }] }));
  // Over the keyboard there's no home indicator to clear: the room goes to the content
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const subs = [Keyboard.addListener('keyboardWillShow', () => setTyping(true)), Keyboard.addListener('keyboardWillHide', () => setTyping(false))];
    return () => subs.forEach((s) => s.remove());
  }, []);
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.fill}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: c.extra.scrim }]} onPress={onClose} accessibilityRole="button" accessibilityLabel={closeLabel} />
        <Animated.View
          style={[styles.sheet, { backgroundColor: c.colors.paper, marginTop: insets.top + 8, paddingBottom: typing ? 16 : insets.bottom + 24 }, slide]}
          accessibilityViewIsModal
          // VoiceOver's escape gesture closes it (the scrim is outside the modal view)
          onAccessibilityEscape={onClose}
          testID={testID}
        >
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
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.content}
            alwaysBounceVertical={false}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
          {footer}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'flex-end' },
  sheet: { flexShrink: 1, borderTopLeftRadius: 36, borderTopRightRadius: 36, paddingHorizontal: 24, paddingTop: 16, gap: 16 },
  grab: { width: 48, height: 6, borderRadius: 3, alignSelf: 'center', marginBottom: 8 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { flexShrink: 1 },
  // Edge to edge, with room below, so the pills' shadows aren't clipped
  scroll: { flexGrow: 0, flexShrink: 1, marginHorizontal: -24, marginBottom: -12 },
  content: { gap: 16, paddingHorizontal: 24, paddingBottom: 12 },
});
