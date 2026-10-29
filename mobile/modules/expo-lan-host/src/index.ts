import { requireOptionalNativeModule } from 'expo-modules-core';
export type HostOperation = 'start' | 'stop' | 'status' | 'pairing-list' | 'approve' | 'reject' | 'local-pair';
export interface NativeLanHostModule {
  capability(): { available: boolean; reason: string };
  request(requestId: string, operation: HostOperation, payload: string): Promise<string>;
}
export default requireOptionalNativeModule<NativeLanHostModule>('ExpoLanHost');
