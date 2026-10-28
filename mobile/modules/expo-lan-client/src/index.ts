import { requireOptionalNativeModule } from 'expo-modules-core';

export interface NativeLanClientModule {
  /** Optional on older installed builds; short device-local tone, no network. */
  playTurnTone?(): void;
  beginRequest(requestId: string): void;
  requestAsync(requestId: string, host: string, port: number, pin: string, method: string,
    path: string, token: string | null, body: string | null): Promise<{ status: number; body: string }>;
  cancelRequest(requestId: string): void;
}

export default requireOptionalNativeModule<NativeLanClientModule>('ExpoLanClient');
