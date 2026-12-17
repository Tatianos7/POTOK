/**
 * Do not pass backend errors through to the browser console. Postgres responses
 * can put a whole rejected row into details, and storage/network errors can
 * embed a signed URL. Keep only the machine fields needed for troubleshooting.
 */
export function privateOperationDiagnostics(error: unknown): { code?: string; status?: number } {
  if (!error || typeof error !== 'object') return {};
  const { code, status } = error as { code?: unknown; status?: unknown };
  return {
    ...(typeof code === 'string' && /^(?:[0-9][A-Z0-9]{4}|PGRST[0-9]{3})$/.test(code) ? { code } : {}),
    ...(typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599 ? { status } : {}),
  };
}
