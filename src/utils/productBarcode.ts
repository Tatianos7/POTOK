// Treat GTINs as strings; never discard leading zeroes or infer a unit.
export function validProductBarcode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code=value.trim();
  if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(code)) return null;
  const digits=Array.from(code,Number);
  const check=digits.pop()!;
  const sum=digits.reverse().reduce((n,d,i)=>n+d*(i%2===0?3:1),0);
  return (10-sum%10)%10===check?code:null;
}

// Keep the formerly working square video profile as an ideal, not a hard
// requirement. Explicit resolution avoids choosing a low-resolution preview;
// unsupported ideals do not prevent the browser from opening its camera.
export function barcodeCameraConstraints(deviceId?: string): MediaTrackConstraints {
  return {
    ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'environment' }),
    width: { ideal: 1280 },
    height: { ideal: 1280 },
    aspectRatio: { ideal: 1 },
  };
}

type FocusConstraintSet = MediaTrackConstraintSet & {
  focusMode?: string | { exact?: string; ideal?: string };
};
type CameraTrack = Pick<MediaStreamTrack, 'getCapabilities' | 'getConstraints' | 'getSettings' | 'applyConstraints'>;

// Apply only an advertised focus mode. applyConstraints REPLACES the entire
// previous constraint set; keep the negotiated camera and geometry. The
// html5-qrcode wrapper rejects aspectRatio at runtime, so use its actual track.
export async function requestContinuousBarcodeFocus(track: CameraTrack): Promise<boolean> {
  try {
    const capabilities = track.getCapabilities() as MediaTrackCapabilities & { focusMode?: string[] };
    if (!Array.isArray(capabilities.focusMode) || !capabilities.focusMode.includes('continuous')) return false;
    const before = track.getSettings() as MediaTrackSettings & { focusMode?: string };
    if (before.focusMode === 'continuous') return true;
    const prior = track.getConstraints() as MediaTrackConstraints & FocusConstraintSet;
    const { focusMode: _oldMode, advanced, ...other } = prior;
    const remaining = advanced?.map(entry => {
      const { focusMode: _oldAdvancedMode, ...rest } = entry as FocusConstraintSet;
      return rest;
    }).filter(entry => Object.keys(entry).length > 0) ?? [];
    const merged = { ...other, ...(remaining.length ? { advanced: remaining } : {}),
      focusMode: { exact: 'continuous' } } as MediaTrackConstraints;
    await track.applyConstraints(merged);
    const after = track.getSettings() as MediaTrackSettings & { focusMode?: string };
    // Some browsers omit this setting. Successful apply is not proof of
    // physical sharpness; don't claim success when a different mode is exposed.
    return after.focusMode === undefined || after.focusMode === 'continuous';
  } catch {
    // Includes unsupported or closed tracks. Manual input remains available.
    return false;
  }
}

// On devices with several lenses, facingMode can choose a fixed-focus or
// unsuitable back camera. Expose one local camera-switch action, only after
// permission and only if a distinct non-front camera has been listed.
export function nextBarcodeCamera(
  devices: Pick<MediaDeviceInfo, 'kind' | 'deviceId' | 'label'>[],
  currentId: string,
): string | undefined {
  if (!currentId) return undefined;
  const nonFront = devices.filter(device => device.kind === 'videoinput' &&
    !!device.deviceId && !/\b(front|selfie|user|frontal)\b|передн|фронт/i.test(device.label));
  const cameras = [...new Set(nonFront.map(device => device.deviceId))];
  const index = cameras.indexOf(currentId);
  if (index < 0) return cameras[0];
  return cameras.length > 1 ? cameras[(index + 1) % cameras.length] : undefined;
}
