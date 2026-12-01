import type { Reminder } from '../types/reminder';
import type { AppSettings } from '../types/reminder';
import type { DigestSettings, NotificationSettings, ReminderOccurrence } from '../../shared/scheduling';

// window.electronAPI の型定義 (preloadで提供)
export interface ElectronAPI {
  syncReminders(reminders: Reminder[], settings?: NotificationSettings): Promise<void>;
  onReminderFired(callback: (occurrences: ReminderOccurrence[]) => void): () => void;
  onFocusReminder(callback: (id: string) => void): () => void;
  onDeepLinkCreateReminder(callback: (title: string) => void): () => void;
  getAutoLaunch(): Promise<boolean>;
  setAutoLaunch(enabled: boolean): Promise<void>;
  getNativeTheme(): Promise<'light' | 'dark'>;
  onThemeChanged(callback: (theme: 'light' | 'dark') => void): () => void;
  setWebhookUrl(url: string): Promise<void>;
  setDisableNativeNotification(disabled: boolean): Promise<void>;
  setDigestSettings(payload: DigestSettings): Promise<void>;
  windowMinimize(): void;
  windowMaximize(): void;
  windowClose(): void;
}

// AppSettings は再エクスポート (他モジュールからの参照用)
export type { AppSettings };

export function getElectronAPI(): ElectronAPI | null {
  return (window as typeof window & { electronAPI?: ElectronAPI }).electronAPI ?? null;
}

export async function syncRemindersToMain(reminders: Reminder[], settings?: NotificationSettings): Promise<void> {
  await getElectronAPI()?.syncReminders(reminders, settings);
}

export async function getAutoLaunch(): Promise<boolean> {
  return (await getElectronAPI()?.getAutoLaunch()) ?? false;
}

export async function setAutoLaunch(enabled: boolean): Promise<void> {
  await getElectronAPI()?.setAutoLaunch(enabled);
}

export async function getNativeTheme(): Promise<'light' | 'dark'> {
  return (await getElectronAPI()?.getNativeTheme()) ?? 'light';
}

export async function setWebhookUrl(url: string): Promise<void> {
  await getElectronAPI()?.setWebhookUrl(url);
}

export async function setDisableNativeNotification(disabled: boolean): Promise<void> {
  await getElectronAPI()?.setDisableNativeNotification(disabled);
}

export async function setDigestSettings(payload: DigestSettings): Promise<void> {
  await getElectronAPI()?.setDigestSettings(payload);
}
