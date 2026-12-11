import { type ReactNode } from 'react';
import { ActivityIndicator, Pressable as RNPressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { DEPTH } from '@memex/core';
import { useTheme } from '../theme/theme';
import { EASE_OUT, MOTION } from './motion';
import { Text } from './Text';

/*
 * Objects: things you press (Memory Cards s02). A molded pill (primary
 * blue with a darker lip; secondary paper with a line ring; ghost flat and
 * quiet), a settle on press (0.97 over 120ms) and a soft spring back, a light
 * haptic tick. Reduced motion keeps the press and drops the travel.
 */

type Variant = 'primary' | 'secondary' | 'ghost';

interface Props extends Omit<PressableProps, 'style' | 'children'> {
  label: string;
  variant?: Variant;
  icon?: ReactNode;
  loading?: boolean;
  /** Smaller, for headers and inline actions. */
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}

export const usePressSettle = () => {
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return {
    style,
    onPressIn: () => {
      if (!reduced) scale.set(withTiming(DEPTH.pressSettle, { duration: MOTION.press, easing: EASE_OUT }));
    },
    onPressOut: () => {
      if (!reduced) scale.set(withSpring(1, { damping: 14, stiffness: 320, mass: 0.6 }));
    },
  };
};

/**
 * The settle for a `({ pressed }) => …` face: the same press, without
 * handlers (it runs on the UI thread and turns round mid-press). With Reduce
 * Motion it dims instead of moving.
 */
export const Settle = ({
  pressed,
  to = DEPTH.pressSettle,
  travel = 0,
  style,
  ...rest
}: ViewProps & { pressed: boolean; to?: number; /** Points it sinks while pressed. */ travel?: number }) => {
  const reduced = useReducedMotion();
  const down = pressed && !reduced;
  const settle = useAnimatedStyle(() => {
    const timing = { duration: down ? MOTION.press : MOTION.release, easing: EASE_OUT };
    return { transform: [{ translateY: withTiming(down ? travel : 0, timing) }, { scale: withTiming(down ? to : 1, timing) }] };
  }, [down, to, travel]);
  return <Animated.View {...rest} style={[style, settle, pressed && reduced && styles.dimmed]} />;
};

export const Button = ({ label, variant = 'secondary', icon, loading, compact, disabled, style, onPress, ...rest }: Props) => {
  const { palette, cards } = useTheme();
  const settle = usePressSettle();
  const primary = variant === 'primary';
  const ghost = variant === 'ghost';
  const fill = primary ? palette.accent : ghost ? 'transparent' : palette.paper;
  const inactive = disabled || loading;
  const spinner = <ActivityIndicator size="small" color={primary ? palette.onAccent : palette.ink} style={compact && styles.smallSpinner} />;

  return (
    <RNPressable
      {...rest}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      onPressIn={settle.onPressIn}
      onPressOut={settle.onPressOut}
      onPress={(e) => {
        void Haptics.impactAsync(primary ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
        onPress?.(e);
      }}
      style={style}
    >
      <Animated.View
        style={[
          styles.button,
          compact && styles.compact,
          {
            // Memory Cards (s02): molded pills, a lit edge and a lip; secondary is paper with a line ring
            backgroundColor: fill,
            borderRadius: 9999,
            minHeight: compact ? 48 : 56,
            paddingHorizontal: compact ? 20 : 28,
            boxShadow: ghost
              ? undefined
              : primary
                ? cards.molded()
                : `inset 0 0 0 2px ${cards.colors.line}, inset 0 -4px 0 0 ${cards.colors.line}`,
            opacity: disabled && !loading ? 0.38 : 1,
          },
          settle.style,
        ]}
      >
        <View style={[styles.content, compact && styles.compactContent]}>
          {icon ? <View style={styles.icon}>{loading ? spinner : icon}</View> : null}
          <View style={styles.label}>
            {/* Without an icon the spinner hangs off the label's left, so the label (and the button's width) stays put */}
            {loading && !icon ? <View style={styles.spinner}>{spinner}</View> : null}
            <Text size={compact ? 's' : 'm'} weight="heavy" tone={primary ? 'onAccent' : ghost ? 'muted' : 'ink'} style={styles.text}>
              {label}
            </Text>
          </View>
        </View>
      </Animated.View>
    </RNPressable>
  );
};

const styles = StyleSheet.create({
  button: { justifyContent: 'center', paddingVertical: 8 },
  compact: {},
  content: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  compactContent: { gap: 6 },
  icon: { width: 20, alignItems: 'center' },
  label: { flexShrink: 1 },
  text: { textAlign: 'center' },
  spinner: { position: 'absolute', right: '100%', top: 0, bottom: 0, justifyContent: 'center', marginRight: 2 },
  smallSpinner: { transform: [{ scale: 0.8 }], marginRight: -2 },
  dimmed: { opacity: 0.8 },
});
