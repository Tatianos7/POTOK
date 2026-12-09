export type WorkoutWriteKind = 'fact' | 'plan';

export function getLocalWorkoutDate(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getWorkoutWriteKind(date: string, today = getLocalWorkoutDate()): WorkoutWriteKind {
  return date > today ? 'plan' : 'fact';
}

// Pending writes created before plan support must retry the original fact destination.
export function getPendingWorkoutWriteKind(kind: WorkoutWriteKind | undefined): WorkoutWriteKind {
  return kind ?? 'fact';
}
