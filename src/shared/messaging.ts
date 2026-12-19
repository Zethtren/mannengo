import browser from 'webextension-polyfill';
import type { Envelope, MessageMap, MessageType, Reply } from './messages';
import { UserFacingError } from './types';

export async function send<T extends MessageType>(type: T, payload: MessageMap[T]['req']): Promise<MessageMap[T]['res']> {
  const env: Envelope<T> = { type, payload };
  const reply = (await browser.runtime.sendMessage(env)) as Reply<T> | undefined;
  if (!reply) throw new UserFacingError('No response from the extension background.', 'Reload the page or re-enable the extension.');
  if (!reply.ok) throw new UserFacingError(reply.error, reply.fix, reply.action);
  return reply.value;
}

/** `sender` is optional so existing one-argument handlers keep working. */
type Handlers = { [K in MessageType]?: (p: MessageMap[K]['req'], sender?: browser.Runtime.MessageSender) => Promise<MessageMap[K]['res']> };

export function handle(handlers: Handlers): void {
  browser.runtime.onMessage.addListener(((msg: unknown, sender?: browser.Runtime.MessageSender) => {
    const env = msg as Envelope | undefined;
    const h = env && (handlers as Record<string, ((p: unknown, s?: browser.Runtime.MessageSender) => Promise<unknown>) | undefined>)[env.type];
    if (!h) return undefined; // not ours / not handled here
    return h(env.payload, sender).then(
      (value) => ({ ok: true, value }),
      (e: unknown) =>
        e instanceof UserFacingError
          ? { ok: false, error: e.message, fix: e.fix, ...(e.action ? { action: e.action } : {}) }
          : { ok: false, error: e instanceof Error ? e.message : String(e) },
    );
  }) as Parameters<typeof browser.runtime.onMessage.addListener>[0]);
}
