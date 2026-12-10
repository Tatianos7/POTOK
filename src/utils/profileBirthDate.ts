export function currentProfileDate(today = new Date()): string {
  return [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
}

export function parseProfileBirthDate(value: string, today = new Date()): { age: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value > currentProfileDate(today)) return null;
  const utc = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(utc.getTime()) || utc.toISOString().slice(0, 10) !== value) return null;
  const [year, month, day] = value.split('-').map(Number);
  if (year < 1) return null;
  const birthdayPending = today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day);
  return { age: today.getFullYear() - year - Number(birthdayPending) };
}
