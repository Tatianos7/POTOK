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

// Camera focus modes are optional browser/device capabilities. Never fail a
// scan just because a device cannot be instructed to refocus.
export async function requestContinuousBarcodeFocus(camera: {
  getRunningTrackCapabilities(): MediaTrackCapabilities;
  applyVideoConstraints(constraints: MediaTrackConstraints): Promise<void>;
}): Promise<boolean> {
  try {
    const capabilities = camera.getRunningTrackCapabilities() as MediaTrackCapabilities & { focusMode?: string[] };
    if (!Array.isArray(capabilities.focusMode) || !capabilities.focusMode.includes('continuous')) return false;
    const focus = { focusMode: 'continuous' } as MediaTrackConstraintSet & { focusMode: string };
    await camera.applyVideoConstraints({ advanced: [focus] });
    return true;
  } catch {
    // Includes unsupported or closed tracks. Manual input remains available.
    return false;
  }
}
