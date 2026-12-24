interface AppRuntime {
  getManifest(): { permissions?: string[] };
  sendNativeMessage(app: string, message: object): Promise<unknown>;
}

/** Set when running inside the iPhone app: only its copy of the extension has this permission. */
export function iphoneApp(): AppRuntime | null {
  const runtime = (globalThis as { browser?: { runtime?: AppRuntime } }).browser?.runtime;
  return runtime?.getManifest?.().permissions?.includes('nativeMessaging') ? runtime : null;
}
