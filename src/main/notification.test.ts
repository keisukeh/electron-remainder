import { afterEach, describe, expect, it, vi } from 'vitest';
import { deferred } from '../test-utils/deferred';

const { show } = vi.hoisted(() => ({ show: vi.fn() }));
vi.mock('electron', () => ({
  Notification: class {
    static isSupported() { return true; }
    on() {}
    show() { show(); }
  },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { NotificationManager } from './notification';

const options = {
  webhookUrl: 'https://example.test/hook',
  disableNativeNotificationOnWebhook: true,
};
const reminder = { id: '1', title: 'Reminder' };

afterEach(() => vi.unstubAllGlobals());

describe('NotificationManager Webhook delivery', () => {
  it('does not show a Windows toast if a Webhook-only delivery succeeds', async () => {
    const fetch = vi.fn(async (_url: URL, _request: RequestInit) => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    await new NotificationManager().notify(reminder, options, vi.fn());

    expect(fetch).toHaveBeenCalledExactlyOnceWith(new URL(options.webhookUrl), expect.objectContaining({
      method: 'POST', body: expect.stringContaining('"message":"Reminder"'), signal: expect.any(AbortSignal),
    }));
    expect(show).not.toHaveBeenCalled();
  });

  it.each(['http error', 'network error', 'invalid URL', 'unsupported protocol'])(
    'falls back to a Windows toast exactly once for %s',
    async (failure) => {
      const fetch = vi.fn(async () => {
        if (failure === 'network error') throw new Error('connection failed');
        return new Response(null, { status: 503 });
      });
      vi.stubGlobal('fetch', fetch);
      const webhookUrl = failure === 'invalid URL' ? 'not-a-url'
        : failure === 'unsupported protocol' ? 'file:///test'
        : options.webhookUrl;

      await new NotificationManager().notify(reminder, { ...options, webhookUrl }, vi.fn());

      expect(show).toHaveBeenCalledTimes(1);
      if (webhookUrl !== options.webhookUrl) expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('shows Windows notifications immediately when both channels are enabled', async () => {
    const response = deferred<Response>();
    vi.stubGlobal('fetch', () => response.promise);
    const sending = new NotificationManager().notify(reminder, {
      ...options, disableNativeNotificationOnWebhook: false,
    }, vi.fn());

    expect(show).toHaveBeenCalledTimes(1);
    response.resolve(new Response(null, { status: 503 }));
    await sending;
    expect(show).toHaveBeenCalledTimes(1);
  });
});
