import { Notification, BrowserWindow } from 'electron';
import path from 'path';
import fs from 'fs';
import type { Reminder } from '../renderer/types/reminder';
import type { DeliverySettings } from '../shared/scheduling';
import type { DigestType } from './scheduler';

const WEBHOOK_TIMEOUT_MS = 10_000;

export class NotificationManager {
  notify(reminder: Pick<Reminder, 'id' | 'title'>, settings: DeliverySettings, onClick: (id: string) => void): Promise<void> {
    return this.deliver(settings, reminder.title, () => this.show(reminder, onClick));
  }

  async notifyDigest(type: DigestType, items: Reminder[], settings: DeliverySettings): Promise<void> {
    if (items.length === 0) return;
    const message = this.formatDigest(type, items, 10, 50).join('\n');
    await this.deliver(settings, message, () => this.showDigest(type, items));
  }

  private async deliver(settings: DeliverySettings, message: string, showNative: () => void): Promise<void> {
    const webhookUrl = settings.webhookUrl.trim();
    if (!webhookUrl) {
      showNative();
      return;
    }
    if (!settings.disableNativeNotificationOnWebhook) showNative();
    const sent = await this.sendWebhook(webhookUrl, message);
    if (settings.disableNativeNotificationOnWebhook && !sent) showNative();
  }

  private resolveIcon(): string | undefined {
    const iconPath = path.join(
      process.resourcesPath ?? path.join(__dirname, '../../resources'),
      'icon.png'
    );
    return fs.existsSync(iconPath) ? iconPath : undefined;
  }

  private show(
    reminder: { id: string; title: string },
    onClickCallback: (id: string) => void
  ): void {
    if (!Notification.isSupported()) {
      console.info('[Notification] Notification.isSupported() = false。WSL / 仮想環境では通知は届きません。');
      this._flashTaskbar();
      return;
    }

    const icon = this.resolveIcon();
    const notification = new Notification({
      title: reminder.title,
      body: '',
      timeoutType: 'never',
      ...(icon ? { icon } : {}),
    });

    notification.on('click', () => onClickCallback(reminder.id));
    notification.on('failed', (_event, error) => {
      console.error('[Notification] 通知の表示に失敗しました:', error);
    });
    notification.show();
  }

  private showDigest(type: DigestType, items: Reminder[]): void {
    if (!Notification.isSupported()) {
      this._flashTaskbar();
      return;
    }

    const [title, ...bodyLines] = this.formatDigest(type, items, 3, 30);
    const icon = this.resolveIcon();
    const notification = new Notification({
      title,
      body: bodyLines.join('\n'),
      timeoutType: 'never',
      ...(icon ? { icon } : {}),
    });
    notification.on('failed', (_event, error) => {
      console.error('[Notification] ダイジェスト通知の表示に失敗しました:', error);
    });
    notification.show();
  }

  private formatDigest(type: DigestType, items: Reminder[], limit: number, titleLength: number): string[] {
    const count = items.length;
    const header = type === 'today'
      ? `📅 今日の予定 (${count}件)`
      : `📆 今週の予定 (${count}件)`;

    const lines = items.slice(0, limit).map((r) => {
      const time = r.nextFireTime
        ? new Date(r.nextFireTime).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })
        : '';
      const shortTitle = r.title.split('\n')[0].slice(0, titleLength);
      return time ? `${time} ${shortTitle}` : shortTitle;
    });
    if (count > limit) lines.push(`...他 ${count - limit} 件`);
    return [header, ...lines];
  }

  private async sendWebhook(webhookUrl: string, message: string): Promise<boolean> {
    try {
      const url = new URL(webhookUrl);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        console.error('[Webhook] HTTP または HTTPS の URL が必要です。');
        return false;
      }
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, app_name: 'ちぃかわりまいんだぁ' }),
        redirect: 'error',
        signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
      });
      void response.body?.cancel().catch(() => {});
      if (!response.ok) console.error(`[Webhook] 送信に失敗しました (HTTP ${response.status})。`);
      return response.ok;
    } catch {
      console.error('[Webhook] URL または通信エラーにより送信できませんでした。');
      return false;
    }
  }

  private _flashTaskbar(): void {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      win.flashFrame(true);
      setTimeout(() => win.flashFrame(false), 5000);
    }
  }
}
