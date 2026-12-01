import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { v4 as uuidv4 } from 'uuid';
import { remainingWeekRange, todayRange } from '../../shared/calendar';
import { matchesOccurrence, type NotificationSettings, type ReminderOccurrence } from '../../shared/scheduling';
import type { Reminder, RecurrenceType } from '../types/reminder';
import { calculateNextFireTime } from '../lib/recurrence';
import { createDexieStorage } from '../lib/dexie-storage';
import { syncRemindersToMain } from '../lib/ipc';

export type ReminderFilter =
  | 'pending'
  | 'done'
  | 'all'
  | 'today'
  | 'thisWeek'
  | RecurrenceType
  | `category:${string}`;

function isDone(r: Reminder): boolean {
  return r.recurrenceType === 'once' && r.nextFireTime === null && !!r.firedAt;
}

function getReminderDisplayTime(r: Reminder): string | null {
  if (r.nextFireTime) return r.nextFireTime;
  if (isDone(r)) return r.dateTime;
  return null;
}

function compareNullableTime(aTime: string | null, bTime: string | null): number {
  if (aTime === null && bTime === null) return 0;
  if (aTime === null) return 1;
  if (bTime === null) return -1;
  return aTime.localeCompare(bTime);
}

function compareTodayAndThisWeekReminders(a: Reminder, b: Reminder): number {
  const doneOrder = Number(isDone(a)) - Number(isDone(b));
  if (doneOrder !== 0) return doneOrder;

  return compareNullableTime(getReminderDisplayTime(a), getReminderDisplayTime(b));
}

function matchesFilter(r: Reminder, filter: ReminderFilter): boolean {
  switch (filter) {
    case 'pending':
      return !isDone(r);
    case 'done':
      return isDone(r);
    case 'all':
      return true;
    case 'today': {
      const displayTime = getReminderDisplayTime(r);
      if (!displayTime) return false;
      if (!r.enabled && !isDone(r)) return false;
      const [start, end] = todayRange(new Date());
      const ft = new Date(displayTime);
      return ft >= start && ft <= end;
    }
    case 'thisWeek': {
      const displayTime = getReminderDisplayTime(r);
      if (!displayTime) return false;
      if (!r.enabled && !isDone(r)) return false;
      const [start, end] = remainingWeekRange(new Date());
      const ft = new Date(displayTime);
      return ft >= start && ft <= end;
    }
    default:
      if (filter.startsWith('category:')) {
        const categoryId = filter.slice('category:'.length);
        return r.categoryId === categoryId;
      }
      // 繰り返しタイプでの絞り込みは完了済みを除外
      return r.recurrenceType === (filter as RecurrenceType) && !isDone(r);
  }
}

const EVERY_DAY_MASK = 0b1111111;

function weekdayMask(days: number[] = []): number {
  return days.length === 0 ? EVERY_DAY_MASK : days.reduce((mask, day) => mask | (1 << day), 0);
}

function changedSchedule(before: Reminder, after: Reminder): boolean {
  if (before.recurrenceType !== after.recurrenceType) return true;
  if (after.recurrenceType === 'once') return before.dateTime !== after.dateTime;

  const previous = before.recurrenceConfig;
  const next = after.recurrenceConfig;
  if (previous.time !== next.time) return true;
  switch (after.recurrenceType) {
    case 'daily': return weekdayMask(previous.daysOfWeek) !== weekdayMask(next.daysOfWeek);
    case 'weekly': return (previous.dayOfWeek ?? 0) !== (next.dayOfWeek ?? 0);
    case 'monthly': return (previous.dayOfMonth ?? 1) !== (next.dayOfMonth ?? 1);
  }
}

function advanceReminder(reminder: Reminder, occurrence: ReminderOccurrence | undefined): Reminder {
  if (!occurrence || !matchesOccurrence(reminder, occurrence)) return reminder;
  const now = new Date(Math.max(Date.now(), Date.parse(occurrence.firedAt)));
  const updated = { ...reminder, firedAt: occurrence.firedAt, updatedAt: now.toISOString() };
  return { ...updated, nextFireTime: calculateNextFireTime(updated, now) };
}

type ReminderEdit = Partial<Pick<Reminder, 'title' | 'categoryId' | 'dateTime' | 'recurrenceType' | 'recurrenceConfig'>>;

interface ReminderState {
  reminders: Reminder[];
  filter: ReminderFilter;
  focusedReminderId: string | null;

  addReminder(data: Omit<Reminder, 'id' | 'createdAt' | 'updatedAt' | 'nextFireTime'>): void;
  updateReminder(id: string, data: ReminderEdit): void;
  deleteReminder(id: string): void;
  toggleEnabled(id: string): void;
  markFired(occurrences: ReminderOccurrence[]): Promise<void>;
  setFilter(filter: ReminderFilter): void;
  setFocusedReminder(id: string | null): void;
  syncToMain(settings?: NotificationSettings): Promise<void>;
  getFilteredReminders(): Reminder[];
  getCountByFilter(filter: ReminderFilter): number;
}

function logSaveError(error: unknown): void {
  console.error('[ReminderStore] Could not save reminders:', error);
}

export const useReminderLoadStatus = create(() => ({ loadFailed: false }));

export const useReminderStore = create<ReminderState>()(
  persist(
    (set, get) => {
      async function saveAndSync(reminders: Reminder[]): Promise<void> {
        try {
          await set({ reminders });
          if (get().reminders === reminders) await get().syncToMain();
        } catch (error) {
          logSaveError(error);
        }
      }

      return {
        reminders: [],
        filter: 'pending',
        focusedReminderId: null,

        addReminder(data) {
          const now = new Date().toISOString();
          const newReminder: Reminder = {
            ...data,
            id: uuidv4(),
            createdAt: now,
            updatedAt: now,
            nextFireTime: null,
          };
          newReminder.nextFireTime = calculateNextFireTime(newReminder);
          void saveAndSync([...get().reminders, newReminder]);
        },

        updateReminder(id, data) {
          void saveAndSync(get().reminders.map((r) => {
            if (r.id !== id) return r;
            const updated: Reminder = { ...r, ...data, updatedAt: new Date().toISOString() };
            if (changedSchedule(r, updated)) {
              updated.firedAt = undefined;
              updated.nextFireTime = calculateNextFireTime(updated);
            }
            return updated;
          }));
        },

        deleteReminder(id) {
          void saveAndSync(get().reminders.filter((r) => r.id !== id));
        },

        toggleEnabled(id) {
          void saveAndSync(get().reminders.map((r) => {
            if (r.id !== id) return r;
            const toggled: Reminder = { ...r, enabled: !r.enabled, updatedAt: new Date().toISOString() };
            if (toggled.enabled && toggled.recurrenceType === 'once') toggled.firedAt = undefined;
            toggled.nextFireTime = calculateNextFireTime(toggled);
            return toggled;
          }));
        },

        async markFired(occurrences) {
          if (!useReminderStore.persist.hasHydrated() || occurrences.length === 0) return;
          const byId = new Map(occurrences.map((occurrence) => [occurrence.id, occurrence]));
          // Save again on replay even if the in-memory transition already happened.
          await saveAndSync(get().reminders.map((reminder) => advanceReminder(reminder, byId.get(reminder.id))));
        },

        setFilter(filter) {
          void Promise.resolve(set({ filter })).catch(logSaveError);
        },

        setFocusedReminder(id) {
          void Promise.resolve(set({ focusedReminderId: id })).catch(logSaveError);
        },

        async syncToMain(settings) {
          if (!useReminderStore.persist.hasHydrated()) return;
          try {
            await syncRemindersToMain(get().reminders, settings);
          } catch (err) {
            console.error('[ReminderStore] syncToMain failed:', err);
          }
        },

        getFilteredReminders() {
          const { reminders, filter } = get();
          return reminders
            .filter((r) => matchesFilter(r, filter))
            .sort((a, b) => {
              if (filter !== 'today' && filter !== 'thisWeek') {
                return compareNullableTime(a.nextFireTime, b.nextFireTime);
              }

              return compareTodayAndThisWeekReminders(a, b);
            });
        },

        getCountByFilter(filter) {
          const { reminders } = get();
          return reminders.filter((r) => matchesFilter(r, filter)).length;
        },
      };
    },
    {
      name: 'reminder-storage',
      storage: createDexieStorage<Pick<ReminderState, 'reminders' | 'filter'>>(true),
      partialize: ({ reminders, filter }) => ({ reminders, filter }),
      onRehydrateStorage: () => {
        useReminderLoadStatus.setState({ loadFailed: false });
        return (_state, error) => {
          if (!error) return;
          console.error('[ReminderStore] Could not restore reminders:', error);
          useReminderLoadStatus.setState({ loadFailed: true });
        };
      },
    },
  ),
);
