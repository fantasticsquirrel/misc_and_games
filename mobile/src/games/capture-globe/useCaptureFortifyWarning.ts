import { useCaptureAlertSettings } from './turnAlerts';

/** Per-device preference, never a match rule; warnings default on during loading. */
export function useCaptureFortifyWarning(){
  const preferences=useCaptureAlertSettings();
  return {enabled:preferences.settings.warnUnusedFortify,ready:preferences.ready,
    setEnabled:(enabled:boolean)=>preferences.set({warnUnusedFortify:enabled})};
}
