import { useState } from 'react';
import { StyleSheet, Text as RNText, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { dueDayKey, fromDayKey, toDayKey, type TaskWithTags } from '@memex/core';
import { MoldedButton } from '../cards/Molded';
import { Sheet } from '../cards/Sheet';
import { useTheme } from '../theme/theme';

/**
 * Pick a due date (the Due sheet's Pick a date…): the system's inline
 * calendar on a bottom sheet, with Cancel and Set. Tasks store a calendar
 * day (`YYYY-MM-DD`, core's toDayKey), so no time zone shifts the day.
 */
export const DueDateSheet = ({
  task: open,
  onSet,
  onClose,
}: {
  /** The task, its title under the sheet's heading; null while closed. */
  task: TaskWithTags | null;
  onSet: (task: TaskWithTags, day: string) => void;
  onClose: () => void;
}) => {
  const { cards: c, palette } = useTheme();
  // The last task's calendar stays while the sheet slides away
  const [task, setTask] = useState(open);
  const [day, setDay] = useState('');
  if (open && open !== task) {
    setTask(open);
    setDay(dueDayKey(open.due_date) ?? toDayKey(new Date()));
  }
  return (
    <Sheet
      open={open !== null}
      onClose={onClose}
      title="Pick a date"
      footer={
        <View style={styles.actions}>
          <MoldedButton label="Cancel" variant="quiet" onPress={onClose} style={styles.flex} wide />
          <MoldedButton label="Set due date" variant="primary" onPress={() => open && onSet(open, day)} style={styles.flex} wide />
        </View>
      }
    >
      <RNText style={[c.type.labelUi, { color: c.colors.muted }]} numberOfLines={2}>
        {task?.title}
      </RNText>
      <DateTimePicker
        value={fromDayKey(day || toDayKey(new Date()))}
        mode="date"
        display="inline"
        accentColor={c.colors.primary}
        themeVariant={palette.dark ? 'dark' : 'light'}
        onValueChange={(_event, date) => setDay(toDayKey(date))}
        testID="due-date-picker"
      />
    </Sheet>
  );
};

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
});
