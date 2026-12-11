import { Pressable, StyleSheet, Text as RNText, View, type AccessibilityActionEvent } from 'react-native';
import { TEXT_SCALE } from '../theme/cards';
import { Settle } from '../ui/Pressable';
import { useCards } from './useCards';

const countFmt = new Intl.NumberFormat();

/** Between tiles; CardsSpaces' grid takes it back round the edges. */
export const TILE_GAP = 14;

/*
 * A space as a colour tile (x03, m02): the count big, the name at the
 * bottom, ink on the space's colour, molded. `wide` + ink is the Tasks tile.
 * A long press opens the space's menu (move, hide; spaces/useSpaceMenu.ts),
 * whose rows are also VoiceOver actions. A space hidden from the Cards row
 * says so under its name.
 */
export const SpaceTile = ({
  name,
  count,
  color,
  onPress,
  wide = false,
  accessibilityLabel,
  hidden = false,
  onLongPress,
  actions = [],
}: {
  name: string;
  count: number;
  color?: string;
  onPress: () => void;
  wide?: boolean;
  accessibilityLabel?: string;
  /** Hidden from the Cards pill row. */
  hidden?: boolean;
  onLongPress?: () => void;
  /** VoiceOver actions (useSpaceMenu's rows). */
  actions?: { name: string; label: string; run: () => void }[];
}) => {
  const c = useCards();
  const ink = !color;
  const bg = color ?? c.colors.ink;
  const fg = ink ? c.colors.paper : c.colors.onColor;
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="link"
      accessibilityLabel={`${accessibilityLabel ?? `${name}, ${count}`}${hidden ? ', hidden from the Cards row' : ''}`}
      accessibilityActions={actions.map(({ name: actionName, label }) => ({ name: actionName, label }))}
      onAccessibilityAction={(event: AccessibilityActionEvent) => actions.find((a) => a.name === event.nativeEvent.actionName)?.run()}
      style={wide ? styles.wideCell : styles.cell}
    >
      {({ pressed }) => (
        <Settle
          pressed={pressed}
          style={[
            wide ? styles.wide : styles.tile,
            {
              backgroundColor: bg,
              borderRadius: c.radius.card,
              boxShadow: `${c.molded(pressed)}, ${c.softShadow}`,
            },
          ]}
        >
          {wide ? (
            <>
              <RNText style={[c.type.title, { color: fg }]}>{name}</RNText>
              <RNText style={[c.type.h1, { color: fg, fontVariant: ['tabular-nums'] }]} maxFontSizeMultiplier={TEXT_SCALE.display}>{countFmt.format(count)}</RNText>
            </>
          ) : (
            <>
              <RNText
                style={[c.type.hero, { fontSize: 48, lineHeight: 50, color: fg, fontVariant: ['tabular-nums'] }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.5}
                maxFontSizeMultiplier={TEXT_SCALE.display}
              >
                {countFmt.format(count)}
              </RNText>
              <View>
                <RNText style={[c.type.title, { color: fg }]} numberOfLines={2}>
                  {name}
                </RNText>
                {hidden && <RNText style={[c.type.labelUi, { color: fg, opacity: 0.75 }]}>Hidden from Cards</RNText>}
              </View>
            </>
          )}
        </Settle>
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  // Two across on every phone, each half the row less half the 14pt gap; a
  // last odd one keeps that width
  cell: { width: '50%', padding: TILE_GAP / 2 },
  wideCell: { width: '100%' },
  tile: { minHeight: 152, padding: 22, gap: 8, justifyContent: 'space-between' },
  wide: { minHeight: 100, paddingHorizontal: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
