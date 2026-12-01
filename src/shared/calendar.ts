import { endOfDay, endOfWeek, startOfDay } from 'date-fns';

export function todayRange(now: Date): [Date, Date] {
  return [startOfDay(now), endOfDay(now)];
}

export function remainingWeekRange(now: Date): [Date, Date] {
  return [startOfDay(now), endOfWeek(now, { weekStartsOn: 1 })];
}
