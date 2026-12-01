import type { NotificationSettings } from '../../shared/scheduling';
import { useReminderStore } from '../stores/reminder-store';
import { getElectronAPI } from './ipc';

export function startReminderSync(settings: NotificationSettings): () => void {
  const stopFired = getElectronAPI()?.onReminderFired((occurrences) => {
    void useReminderStore.getState().markFired(occurrences);
  });
  const sync = () => void useReminderStore.getState().syncToMain(settings);
  const stopHydration = useReminderStore.persist.onFinishHydration(sync);

  if (useReminderStore.persist.hasHydrated()) sync();
  return () => {
    stopFired?.();
    stopHydration();
  };
}
