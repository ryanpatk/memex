import { useState } from 'react';
import { Pressable, StyleSheet, Text as RNText, TextInput, View, type AccessibilityActionEvent } from 'react-native';
import { CalendarPlus } from 'lucide-react-native';
import { dueLabel, isOverdue, daysUntilDue, type JournalSpace, type TaskWithTags } from '@memex/core';
import type { MenuItem } from '../journal/entryMenu';
import { TaskCheck } from '../journal/parts';
import { useTheme } from '../theme/theme';
import { TEXT_SCALE } from '../theme/cards';
import { Settle } from '../ui/Pressable';
import { SpaceChip } from '../ui/SpaceChip';
import { useCards } from '../cards/useCards';

/*
 * One task (s09 task row, m03; web: .tk-row): its own paper row with the big
 * check, the title (press to rename it in place), the other spaces it's in, and its due date as a chip you
 * press to change. Long-press for the menu (also VoiceOver actions).
 */
export const TaskRow = ({
  task,
  checked,
  chips,
  now,
  menu,
  onToggle,
  onDue,
  onMenu,
  renaming = false,
  onRename,
  onRenamed,
}: {
  task: TaskWithTags;
  /** Ticked, including a task that's holding in its group for a beat. */
  checked: boolean;
  /** Spaces to show as chips (the group's own space is left out). */
  chips: JournalSpace[];
  now?: Date;
  menu: MenuItem[];
  onToggle: () => void;
  onDue: () => void;
  onMenu: () => void;
  /** The title is a field. */
  renaming?: boolean;
  /** Press on the title. */
  onRename?: () => void;
  /** Done renaming, with what it says now (null: leave it as it was). */
  onRenamed?: (title: string | null) => void;
}) => {
  const { cards: c, palette } = useTheme();
  const pending = task.id.startsWith('temp-');
  const dueBelow = !checked && chips.length > 0 && Boolean(task.due_date);
  return (
    <View
      style={[styles.row, { backgroundColor: c.colors.paper, boxShadow: `inset 0 2px 0 0 ${palette.lit}, ${c.softShadow}` }, pending && styles.pending]}
      testID={`task-row-${task.id}`}
    >
      <TaskCheck done={checked} label={task.title} onPress={onToggle} />
      <View style={styles.text}>
        {renaming && onRenamed ? (
          <RenameField task={task} onDone={onRenamed} />
        ) : (
        <Pressable
          onPress={pending ? undefined : onRename}
          onLongPress={onMenu}
          delayLongPress={350}
          accessibilityLabel={`Task: ${task.title}${checked ? ', done' : ''}`}
          accessibilityHint={onRename ? 'Renames it. Long-press for more' : 'Long-press for more'}
          accessibilityActions={menu.map((i) => ({ name: i.name, label: i.label }))}
          onAccessibilityAction={(e: AccessibilityActionEvent) => menu.find((i) => i.name === e.nativeEvent.actionName)?.run()}
        >
          <RNText style={[c.type.title, { color: checked ? c.colors.faint : c.colors.ink }, checked && styles.struck]} numberOfLines={3}>
            {task.title.trim() || 'Untitled task'}
          </RNText>
        </Pressable>
        )}
        {chips.length > 0 && (
          <View style={styles.chips}>
            {chips.map((s) => (
              <SpaceChip key={s.id} space={s} />
            ))}
            {/* Beside the spaces, so the title keeps its width */}
            {dueBelow && <DueChip task={task} now={now} onPress={onDue} />}
          </View>
        )}
      </View>
      {!checked && !dueBelow && <DueChip task={task} now={now} onPress={onDue} />}
    </View>
  );
};

/** The title as a field, on one wrapped line as it was: Done or a tap elsewhere keeps it, emptied leaves it alone. */
const RenameField = ({ task, onDone }: { task: TaskWithTags; onDone: (title: string | null) => void }) => {
  const c = useCards();
  const [title, setTitle] = useState(task.title);
  return (
    <TextInput
      value={title}
      onChangeText={(next) => setTitle(next.replace(/\n/g, ' '))}
      autoFocus
      selectTextOnFocus
      multiline
      submitBehavior="blurAndSubmit"
      returnKeyType="done"
      maxLength={200}
      onBlur={() => onDone(title.trim() ? title : null)}
      accessibilityLabel={`Rename “${task.title}”`}
      selectionColor={c.colors.primary}
      style={[c.type.title, styles.field, { color: c.colors.ink, backgroundColor: c.colors.well }]}
      testID={`task-rename-${task.id}`}
    />
  );
};

/** The due date (s09 `.due`): a 36px pill; today gold, overdue red, the rest a quiet well. No date: a calendar button. */
export const DueChip = ({ task, now = new Date(), onPress }: { task: TaskWithTags; now?: Date; onPress: () => void }) => {
  const c = useCards();
  const label = dueLabel(task.due_date, now);
  const overdue = isOverdue(task, now);
  const soon = !overdue && daysUntilDue(task.due_date, now) === 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ? `Due ${label}${overdue ? ', overdue' : ''}. Change due date` : 'Set a due date'}
      onPress={onPress}
      hitSlop={8}
      disabled={task.id.startsWith('temp-')}
    >
      {({ pressed }) =>
        label ? (
          <Settle pressed={pressed} style={[styles.due, { backgroundColor: overdue ? c.colors.errorBg : soon ? c.extra.todayBg : c.colors.well }]}>
            <RNText
              numberOfLines={1}
              maxFontSizeMultiplier={TEXT_SCALE.control}
              style={[
                c.type.labelUi,
                { fontFamily: 'Inter_600SemiBold', color: overdue ? c.colors.error : soon ? c.extra.todayInk : c.colors.muted, fontVariant: ['tabular-nums'] },
              ]}
            >
              {label}
            </RNText>
          </Settle>
        ) : (
          <Settle pressed={pressed} to={0.95} style={styles.addDue}>
            <CalendarPlus size={22} color={c.colors.faint} strokeWidth={2.25} />
          </Settle>
        )
      }
    </Pressable>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 76, borderRadius: 24, paddingLeft: 16, paddingRight: 14, paddingVertical: 12 },
  pending: { opacity: 0.6 },
  text: { flex: 1, minWidth: 0, gap: 8 },
  field: { minHeight: 44, borderRadius: 14, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8, marginVertical: -4, marginLeft: -8 },
  struck: { textDecorationLine: 'line-through' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  due: { minHeight: 36, borderRadius: 18, paddingHorizontal: 12, justifyContent: 'center' },
  addDue: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
