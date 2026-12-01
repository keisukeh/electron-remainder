import type { Reminder, RecurrenceType } from '../renderer/types/reminder';

export interface ReminderOccurrence {
  id: string;
  scheduledTime: string;
  recurrenceType: RecurrenceType;
  firedAt: string;
}

export function matchesOccurrence(reminder: Reminder, occurrence: ReminderOccurrence): boolean {
  return reminder.enabled && reminder.nextFireTime === occurrence.scheduledTime
    && reminder.recurrenceType === occurrence.recurrenceType;
}

export interface DigestSettings {
  todayEnabled: boolean;
  todayTime: string;
  weeklyEnabled: boolean;
  weeklyTime: string;
  weeklyDay: number;
}

export interface DeliverySettings {
  webhookUrl: string;
  disableNativeNotificationOnWebhook: boolean;
}

export interface NotificationSettings extends DeliverySettings {
  digest: DigestSettings;
}
