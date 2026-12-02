type SettingsCacheMessage =
  | { type: 'RUBRICA_SETTINGS_READ'; account: string; workspace: string }
  | { type: 'RUBRICA_SETTINGS_WRITE'; account: string; workspace: string; canEditIdentity: boolean };

export function settingsMenuCache(message: SettingsCacheMessage): Promise<boolean | null> {
  const worker = typeof navigator === 'undefined' ? null : navigator.serviceWorker?.controller;
  if (!worker || typeof MessageChannel === 'undefined') return Promise.resolve(null);

  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel();
    const finish = (value: boolean | null) => {
      clearTimeout(timeout);
      port1.close();
      resolve(value);
    };
    const timeout = setTimeout(() => finish(null), 150);
    port1.onmessage = ({ data }) => finish(typeof data === 'boolean' ? data : null);
    try {
      worker.postMessage(message, [port2]);
    } catch {
      port2.close();
      finish(null);
    }
  });
}
