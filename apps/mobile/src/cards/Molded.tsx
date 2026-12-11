import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text as RNText, type StyleProp, type ViewStyle } from 'react-native';
import { TEXT_SCALE } from '../theme/cards';
import { Settle } from '../ui/Pressable';
import { useCards } from './useCards';

/*
 * Molded controls (s02): a lit top edge and a darker lip that flattens when
 * pressed. RoundButton is the 44px circle (⌕, account, ←, •••); MoldedButton
 * the 56px pill (primary blue, or paper with a line ring; quiet is flat).
 */

export const CardsRoundButton = ({
  onPress,
  label,
  children,
  size = 44,
  primary = false,
}: {
  onPress: () => void;
  label: string;
  children: ReactNode;
  size?: number;
  primary?: boolean;
}) => {
  const c = useCards();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={6}>
      {({ pressed }) => (
        <Settle
          pressed={pressed}
          to={0.95}
          style={[
            styles.round,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: primary ? c.colors.primary : c.colors.paper,
              boxShadow: primary
                ? c.molded(pressed)
                : pressed
                  ? `inset 0 3px 0 0 #0000001a, inset 0 0 0 2px ${c.colors.line}`
                  : `inset 0 0 0 2px ${c.colors.line}, inset 0 -4px 0 0 ${c.colors.line}`,
            },
          ]}
        >
          {children}
        </Settle>
      )}
    </Pressable>
  );
};

export const MoldedButton = ({
  label,
  onPress,
  variant = 'secondary',
  wide = false,
  style,
  accessibilityLabel,
  disabled,
  testID,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'quiet';
  wide?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  disabled?: boolean;
  testID?: string;
}) => {
  const c = useCards();
  const primary = variant === 'primary';
  const quiet = variant === 'quiet';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      style={[wide && styles.wide, style]}
      testID={testID}
    >
      {({ pressed }) => (
        <Settle
          pressed={pressed}
          travel={quiet ? 0 : 2}
          style={[
            styles.pill,
            wide && styles.widePill,
            {
              backgroundColor: primary ? c.colors.primary : quiet ? (pressed ? c.colors.well : 'transparent') : c.colors.paper,
              boxShadow: quiet
                ? undefined
                : primary
                  ? c.molded(pressed)
                  : pressed
                    ? `inset 0 3px 0 0 #0000001a, inset 0 0 0 2px ${c.colors.line}`
                    : `inset 0 0 0 2px ${c.colors.line}, inset 0 -4px 0 0 ${c.colors.line}`,
              opacity: disabled ? 0.38 : 1,
            },
          ]}
        >
          {/* Wide ones sit two in a row on a narrow phone: the label shrinks a little before it's cut */}
          <RNText
            style={[c.type.title, wide && styles.wideLabel, { fontSize: 19, color: primary ? '#ffffff' : quiet ? c.colors.muted : c.colors.ink }]}
            numberOfLines={1}
            adjustsFontSizeToFit={wide}
            minimumFontScale={0.85}
            maxFontSizeMultiplier={TEXT_SCALE.control}
          >
            {label}
          </RNText>
        </Settle>
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  round: { alignItems: 'center', justifyContent: 'center' },
  pill: { minHeight: 56, borderRadius: 9999, paddingHorizontal: 28, alignItems: 'center', justifyContent: 'center' },
  wide: { flexGrow: 1 },
  widePill: { paddingHorizontal: 16 },
  wideLabel: { alignSelf: 'stretch', textAlign: 'center' },
});
