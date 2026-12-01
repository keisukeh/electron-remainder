import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Reminder } from '../renderer/types/reminder';
import { Scheduler } from './scheduler';

function localTime(day: number, hour: number, minute = 0, second = 0): Date {
  return new Date(2026, 11, day, hour, minute, second);
}

function reminder(id: string, due: Date, recurrenceType: Reminder['recurrenceType'] = 'once'): Reminder {
  return {
    id, title: id, recurrenceType, recurrenceConfig: { time: '09:00' },
    enabled: true, dateTime: due.toISOString(), nextFireTime: due.toISOString(),
    createdAt: due.toISOString(), updatedAt: due.toISOString(),
  };
}

const callbacks = () => ({ onNotify: vi.fn(), onFired: vi.fn(), onDigest: vi.fn() });

describe('Scheduler', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('checks at the scheduled minute, not early', () => {
    const due = localTime(1, 9);
    vi.setSystemTime(localTime(1, 8, 59, 40));
    const scheduler = new Scheduler();
    const handlers = callbacks();
    scheduler.start(handlers);
    scheduler.updateReminders([reminder('daily', due, 'daily')]);
    expect(handlers.onNotify).not.toHaveBeenCalled();

    vi.advanceTimersByTime(20_000);

    expect(handlers.onNotify).toHaveBeenCalledTimes(1);
    scheduler.stop();
  });

  it('replays completion without repeating the notification until a new snapshot supersedes it', () => {
    vi.setSystemTime(localTime(2, 9, 6));
    const overdue = reminder('daily', localTime(1, 9), 'daily');
    const scheduler = new Scheduler();
    const handlers = callbacks();
    scheduler.start(handlers);

    scheduler.updateReminders([overdue]);
    scheduler.updateReminders([{ ...overdue, title: 'Renamed' }]);
    scheduler.checkNow();

    expect(handlers.onNotify).toHaveBeenCalledExactlyOnceWith(overdue);
    expect(handlers.onFired).toHaveBeenCalledTimes(3);
    expect(handlers.onFired).toHaveBeenLastCalledWith([{
      id: overdue.id, scheduledTime: overdue.nextFireTime,
      recurrenceType: 'daily', firedAt: localTime(2, 9, 6).toISOString(),
    }]);

    scheduler.updateReminders([{ ...overdue, nextFireTime: localTime(3, 9).toISOString() }]);
    expect(handlers.onFired).toHaveBeenCalledTimes(3);
    vi.setSystemTime(localTime(3, 9));
    scheduler.checkNow();
    expect(handlers.onNotify).toHaveBeenCalledTimes(2);
    scheduler.stop();
  });

  it('rejects disabled and invalid dates without preventing a restored overdue once from firing', () => {
    vi.setSystemTime(localTime(2, 9));
    const due = reminder('due', localTime(1, 9));
    const scheduler = new Scheduler();
    const handlers = callbacks();
    scheduler.start(handlers);
    scheduler.updateReminders([
      { ...due, id: 'disabled', enabled: false },
      { ...due, id: 'invalid', nextFireTime: 'invalid' },
      due,
    ]);
    expect(handlers.onNotify).toHaveBeenCalledExactlyOnceWith(due);
    scheduler.stop();
  });

  it('only sends a digest once per local date, including after restart', () => {
    const deliveredDates = {};
    const handlers = callbacks();
    const settings = { todayEnabled: true, todayTime: '08:00', weeklyEnabled: false, weeklyTime: '08:00', weeklyDay: 1 };
    const today = reminder('today', localTime(1, 16));
    const tomorrow = reminder('tomorrow', localTime(2, 16));
    vi.setSystemTime(localTime(1, 8));
    const scheduler = new Scheduler(deliveredDates);
    scheduler.start(handlers);
    scheduler.updateDigestSettings(settings);
    expect(handlers.onDigest).not.toHaveBeenCalled();

    scheduler.updateReminders([today, tomorrow]);
    vi.setSystemTime(localTime(1, 15));
    scheduler.checkNow();
    scheduler.stop();

    const restarted = new Scheduler(deliveredDates);
    restarted.start(handlers);
    restarted.updateReminders([today, tomorrow]);
    restarted.updateDigestSettings(settings);
    vi.setSystemTime(localTime(2, 8));
    restarted.checkNow();
    restarted.stop();

    expect(handlers.onDigest.mock.calls).toEqual([
      ['today', [today], '2026-12-01'],
      ['today', [tomorrow], '2026-12-02'],
    ]);
  });
});
