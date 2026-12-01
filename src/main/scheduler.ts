import { format } from 'date-fns';
import type { Reminder } from '../renderer/types/reminder';
import { remainingWeekRange, todayRange } from '../shared/calendar';
import { matchesOccurrence, type DigestSettings, type ReminderOccurrence } from '../shared/scheduling';

export type DigestType = 'today' | 'week';
export type DigestDates = Partial<Record<DigestType, string>>;

interface SchedulerCallbacks {
  onNotify: (reminder: Reminder) => void;
  onFired: (occurrences: ReminderOccurrence[]) => void;
  onDigest: (type: DigestType, items: Reminder[], localDate: string) => void;
}

const MINUTE_MS = 60_000;

function isDigestDue(now: Date, target: string): boolean {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(target) && format(now, 'HH:mm') >= target;
}

export class Scheduler {
  private reminders: Reminder[] = [];
  private timer: NodeJS.Timeout | null = null;
  private callbacks: SchedulerCallbacks | null = null;
  private digestSettings: DigestSettings | null = null;
  private pending = new Map<string, ReminderOccurrence>();

  constructor(private readonly deliveredDates: DigestDates = {}) {}

  start(callbacks: SchedulerCallbacks): void {
    this.callbacks = callbacks;
    this.checkNow();
  }

  stop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.callbacks = null;
  }

  checkNow(): void {
    if (!this.callbacks) return;
    if (this.timer !== null) clearTimeout(this.timer);

    const now = new Date();
    this.timer = setTimeout(() => this.checkNow(), MINUTE_MS - (now.getTime() % MINUTE_MS));
    this.checkReminders(now);
    this.checkDigest(now);
  }

  updateReminders(reminders: Reminder[]): void {
    this.reminders = reminders;
    const byId = new Map(reminders.map((reminder) => [reminder.id, reminder]));
    // The renderer sends its snapshot after saving it. An unchanged occurrence still needs delivery.
    for (const [id, occurrence] of this.pending) {
      const reminder = byId.get(id);
      if (!reminder || !matchesOccurrence(reminder, occurrence)) this.pending.delete(id);
    }
    this.checkNow();
  }

  updateDigestSettings(settings: DigestSettings): void {
    this.digestSettings = settings;
  }

  private checkReminders(now: Date): void {
    const nowMs = now.getTime();
    for (const reminder of this.reminders) {
      const { id, nextFireTime, recurrenceType } = reminder;
      if (!reminder.enabled || !nextFireTime || this.pending.has(id)) continue;
      if (!(Date.parse(nextFireTime) <= nowMs)) continue;

      this.pending.set(id, { id, recurrenceType, scheduledTime: nextFireTime, firedAt: now.toISOString() });
      this.callbacks?.onNotify(reminder);
    }
    if (this.pending.size > 0) this.callbacks?.onFired([...this.pending.values()]);
  }

  private checkDigest(now: Date): void {
    const settings = this.digestSettings;
    if (!settings) return;
    const date = format(now, 'yyyy-MM-dd');

    if (settings.todayEnabled && isDigestDue(now, settings.todayTime)) {
      this.deliverDigest('today', date, todayRange(now));
    }
    if (settings.weeklyEnabled && now.getDay() === settings.weeklyDay && isDigestDue(now, settings.weeklyTime)) {
      this.deliverDigest('week', date, remainingWeekRange(now));
    }
  }

  private deliverDigest(type: DigestType, date: string, [start, end]: [Date, Date]): void {
    if (this.deliveredDates[type] === date) return;
    const items = this.reminders.filter(({ enabled, nextFireTime }) => {
      if (!enabled || !nextFireTime) return false;
      const time = Date.parse(nextFireTime);
      return time >= start.getTime() && time <= end.getTime();
    });
    if (items.length === 0) return;

    this.deliveredDates[type] = date;
    this.callbacks?.onDigest(type, items, date);
  }
}
