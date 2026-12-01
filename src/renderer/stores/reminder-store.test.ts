import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationSettings, ReminderOccurrence } from '../../shared/scheduling';
import { deferred } from '../../test-utils/deferred';
import type { Reminder } from '../types/reminder';

const { getItem, setItem, syncRemindersToMain, onReminderFired } = vi.hoisted(() => ({
  getItem: vi.fn(async (_key: string): Promise<unknown> => null),
  setItem: vi.fn(async () => undefined),
  syncRemindersToMain: vi.fn(async (_reminders: Reminder[], _settings?: NotificationSettings): Promise<void> => {}),
  onReminderFired: vi.fn((_listener: (occurrences: ReminderOccurrence[]) => void): (() => void) => vi.fn()),
}));

vi.mock('../lib/dexie-storage', () => ({
  createDexieStorage: () => ({ getItem, setItem, removeItem: vi.fn() }),
  dexieStorage: { getItem, setItem, removeItem: vi.fn() },
}));

vi.mock('../lib/ipc', () => ({
  syncRemindersToMain,
  getElectronAPI: () => ({ onReminderFired }),
}));

import { useReminderStore } from './reminder-store';
import { startReminderSync } from '../lib/reminder-sync';
import { Scheduler } from '../../main/scheduler';

const notifications: NotificationSettings = {
  webhookUrl: '', disableNativeNotificationOnWebhook: false,
  digest: { todayEnabled: false, todayTime: '08:00', weeklyEnabled: false, weeklyTime: '08:00', weeklyDay: 1 },
};

function toIso(year: number, monthIndex: number, day: number, hour: number, minute: number): string {
  return new Date(year, monthIndex, day, hour, minute, 0, 0).toISOString();
}

function createReminder(overrides: Partial<Reminder>): Reminder {
  return {
    id: overrides.id ?? 'reminder-id',
    title: overrides.title ?? 'test reminder',
    dateTime: overrides.dateTime ?? toIso(2026, 2, 30, 9, 0),
    recurrenceType: overrides.recurrenceType ?? 'once',
    recurrenceConfig: overrides.recurrenceConfig ?? { time: '09:00' },
    enabled: overrides.enabled ?? true,
    nextFireTime: overrides.nextFireTime ?? null,
    firedAt: overrides.firedAt,
    createdAt: overrides.createdAt ?? toIso(2026, 2, 29, 12, 0),
    updatedAt: overrides.updatedAt ?? toIso(2026, 2, 29, 12, 0),
    categoryId: overrides.categoryId,
  };
}

describe('useReminderStore schedule filters', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 2, 30, 9, 0, 0, 0));
    useReminderStore.setState({ reminders: [], filter: 'pending', focusedReminderId: null });
  });

  afterEach(() => {
    vi.useRealTimers();
    useReminderStore.setState({ reminders: [], filter: 'pending', focusedReminderId: null });
  });

  it('today フィルタは未送信を先、送信済み once を後ろに並べ、各グループ内では日時順にする', () => {
    const pendingTodayEarlier = createReminder({
      id: 'pending-today-earlier',
      title: 'pending today earlier',
      recurrenceType: 'daily',
      dateTime: toIso(2026, 2, 28, 8, 0),
      nextFireTime: toIso(2026, 2, 30, 10, 0),
      firedAt: undefined,
    });
    const pendingTodayLater = createReminder({
      id: 'pending-today-later',
      title: 'pending today later',
      recurrenceType: 'daily',
      dateTime: toIso(2026, 2, 28, 18, 0),
      nextFireTime: toIso(2026, 2, 30, 18, 0),
      firedAt: undefined,
    });
    const sentOnceTodayEarlier = createReminder({
      id: 'sent-once-today-earlier',
      title: 'sent once today earlier',
      dateTime: toIso(2026, 2, 30, 12, 0),
      firedAt: toIso(2026, 2, 30, 12, 1),
    });
    const sentOnceTodayLater = createReminder({
      id: 'sent-once-today-later',
      title: 'sent once today later',
      dateTime: toIso(2026, 2, 30, 15, 0),
      firedAt: toIso(2026, 2, 30, 15, 1),
    });
    const sentOnceOutOfRange = createReminder({
      id: 'sent-once-next-week',
      title: 'sent once next week',
      dateTime: toIso(2026, 3, 6, 9, 0),
      firedAt: toIso(2026, 3, 6, 9, 1),
    });

    useReminderStore.setState({
      reminders: [
        sentOnceTodayLater,
        pendingTodayLater,
        sentOnceOutOfRange,
        pendingTodayEarlier,
        sentOnceTodayEarlier,
      ],
      filter: 'today',
    });

    const ids = useReminderStore
      .getState()
      .getFilteredReminders()
      .map((reminder) => reminder.id);

    expect(ids).toEqual([
      'pending-today-earlier',
      'pending-today-later',
      'sent-once-today-earlier',
      'sent-once-today-later',
    ]);
    expect(useReminderStore.getState().getCountByFilter('today')).toBe(4);
  });

  it('thisWeek フィルタは未送信を先、送信済み once を後ろに並べ、各グループ内では日時順にする', () => {
    const pendingToday = createReminder({
      id: 'pending-today',
      title: 'pending today',
      recurrenceType: 'daily',
      dateTime: toIso(2026, 2, 28, 18, 0),
      nextFireTime: toIso(2026, 2, 30, 18, 0),
      firedAt: undefined,
    });
    const pendingThisWeek = createReminder({
      id: 'pending-this-week',
      title: 'pending this week',
      recurrenceType: 'weekly',
      recurrenceConfig: { time: '11:00', dayOfWeek: 5 },
      dateTime: toIso(2026, 2, 20, 11, 0),
      nextFireTime: toIso(2026, 3, 3, 11, 0),
      firedAt: undefined,
    });
    const sentOnceToday = createReminder({
      id: 'sent-once-today',
      title: 'sent once today',
      dateTime: toIso(2026, 2, 30, 15, 0),
      firedAt: toIso(2026, 2, 30, 15, 1),
    });
    const sentOnceThisWeek = createReminder({
      id: 'sent-once-this-week',
      title: 'sent once this week',
      dateTime: toIso(2026, 3, 2, 10, 0),
      firedAt: toIso(2026, 3, 2, 10, 1),
    });
    const sentOnceOutOfRange = createReminder({
      id: 'sent-once-next-week',
      title: 'sent once next week',
      dateTime: toIso(2026, 3, 6, 9, 0),
      firedAt: toIso(2026, 3, 6, 9, 1),
    });

    useReminderStore.setState({
      reminders: [
        sentOnceOutOfRange,
        sentOnceThisWeek,
        pendingThisWeek,
        sentOnceToday,
        pendingToday,
      ],
      filter: 'thisWeek',
    });

    const ids = useReminderStore
      .getState()
      .getFilteredReminders()
      .map((reminder) => reminder.id);

    expect(ids).toEqual([
      'pending-today',
      'pending-this-week',
      'sent-once-today',
      'sent-once-this-week',
    ]);
    expect(useReminderStore.getState().getCountByFilter('thisWeek')).toBe(4);
  });
});

describe('reminder synchronization and firing', () => {
  const due = toIso(2026, 2, 30, 9, 0);
  const firedAt = toIso(2026, 2, 30, 9, 1);

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(firedAt));
    await useReminderStore.persist.rehydrate();
    useReminderStore.setState({ reminders: [], filter: 'pending' });
  });

  afterEach(() => vi.useRealTimers());

  it('subscribes before sending restored reminders and never sends the placeholder list', async () => {
    const saved = createReminder({ dateTime: due, nextFireTime: due });
    const read = deferred<unknown>();
    getItem.mockReturnValueOnce(read.promise);
    const hydrating = useReminderStore.persist.rehydrate();
    const stop = startReminderSync(notifications);

    expect(onReminderFired).toHaveBeenCalledTimes(1);
    expect(syncRemindersToMain).not.toHaveBeenCalled();
    read.resolve({ state: { reminders: [saved] } });
    await hydrating;

    expect(syncRemindersToMain).toHaveBeenCalledExactlyOnceWith([saved], notifications);
    stop();
  });

  it('completes an overdue restored reminder after the first IPC event is lost, without notifying again', async () => {
    const saved = createReminder({ dateTime: due, nextFireTime: due });
    const scheduler = new Scheduler();
    const notify = vi.fn();
    const savedCompletion = deferred<void>();
    let deliver = false;
    let listener: ((occurrences: ReminderOccurrence[]) => void) | undefined;
    onReminderFired.mockImplementationOnce((callback) => {
      listener = callback;
      return () => { listener = undefined; };
    });
    syncRemindersToMain
      .mockImplementationOnce(async (reminders) => scheduler.updateReminders(reminders))
      .mockImplementationOnce(async (reminders) => {
        scheduler.updateReminders(reminders);
        savedCompletion.resolve();
      });
    scheduler.start({
      onNotify: notify,
      onDigest: vi.fn(),
      onFired: (occurrences) => { if (deliver) listener?.(occurrences); },
    });
    getItem.mockResolvedValueOnce({ state: { reminders: [saved] } });
    const hydrating = useReminderStore.persist.rehydrate();
    const stopSync = startReminderSync(notifications);
    try {
      await hydrating;
      expect(useReminderStore.getState().getCountByFilter('done')).toBe(0);
      deliver = true;
      scheduler.checkNow();
      await savedCompletion.promise;
      scheduler.checkNow();

      expect(notify).toHaveBeenCalledExactlyOnceWith(saved);
      expect(useReminderStore.getState().getCountByFilter('done')).toBe(1);
    } finally {
      stopSync();
      scheduler.stop();
    }
  });

  it('acknowledges completion by synchronizing only after it is saved', async () => {
    const scheduled = createReminder({ dateTime: due, nextFireTime: due });
    useReminderStore.setState({ reminders: [scheduled] });
    const pendingSave = deferred<undefined>();
    setItem.mockReturnValueOnce(pendingSave.promise);

    const fired = useReminderStore.getState().markFired([{
      id: scheduled.id, scheduledTime: due, recurrenceType: 'once', firedAt,
    }]);
    expect(syncRemindersToMain).not.toHaveBeenCalled();
    pendingSave.resolve(undefined);
    await fired;

    expect(syncRemindersToMain).toHaveBeenCalledOnce();
    expect(useReminderStore.getState().getCountByFilter('done')).toBe(1);
  });

  it('leaves a newer schedule unchanged when an older fire event arrives', async () => {
    const future = toIso(2026, 2, 31, 9, 0);
    const rescheduled = createReminder({ dateTime: future, nextFireTime: future });
    useReminderStore.setState({ reminders: [rescheduled] });

    await useReminderStore.getState().markFired([{
      id: rescheduled.id, scheduledTime: due, recurrenceType: 'once', firedAt,
    }]);

    expect(useReminderStore.getState().reminders).toEqual([rescheduled]);
  });

  it('does not acknowledge failed writes, then saves on replay without changing the firing date', async () => {
    const scheduled = createReminder({ dateTime: due, nextFireTime: due });
    const occurrence = { id: scheduled.id, scheduledTime: due, recurrenceType: 'once', firedAt } as const;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    useReminderStore.setState({ reminders: [scheduled] });
    setItem.mockRejectedValueOnce(new Error('write failed'));

    await useReminderStore.getState().markFired([occurrence]);
    expect(syncRemindersToMain).not.toHaveBeenCalled();

    vi.setSystemTime(new Date(toIso(2026, 2, 30, 9, 2)));
    await useReminderStore.getState().markFired([occurrence]);
    expect(syncRemindersToMain).toHaveBeenCalledOnce();
    expect(useReminderStore.getState().reminders[0].firedAt).toBe(firedAt);
  });

  it('advances overdue recurring schedules past the current time rather than replaying intervening occurrences', async () => {
    const scheduled = createReminder({ recurrenceType: 'daily', nextFireTime: due });
    useReminderStore.setState({ reminders: [scheduled] });
    vi.setSystemTime(new Date(toIso(2026, 3, 3, 10, 0)));

    await useReminderStore.getState().markFired([{
      id: scheduled.id, scheduledTime: due, recurrenceType: 'daily', firedAt,
    }]);

    expect(useReminderStore.getState().reminders[0].nextFireTime).toBe(toIso(2026, 3, 4, 9, 0));
  });

  it('reopens a completed once only when its date changes', () => {
    const future = toIso(2026, 2, 31, 9, 0);
    const completed = createReminder({ dateTime: due, firedAt });
    useReminderStore.setState({ reminders: [completed] });
    const { updateReminder } = useReminderStore.getState();

    updateReminder(completed.id, { title: 'Renamed' });
    expect(useReminderStore.getState().getCountByFilter('done')).toBe(1);
    updateReminder(completed.id, { dateTime: future });
    expect(useReminderStore.getState().reminders[0]).toMatchObject({ firedAt: undefined, nextFireTime: future });
  });

  it('keeps the due occurrence when only a recurring title or category changes', () => {
    const scheduled = createReminder({ recurrenceType: 'daily', nextFireTime: due });
    useReminderStore.setState({ reminders: [scheduled] });

    useReminderStore.getState().updateReminder(scheduled.id, { title: 'Renamed', categoryId: 'work' });

    expect(useReminderStore.getState().reminders[0].nextFireTime).toBe(due);
  });
});
