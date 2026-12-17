import { BadRequestException } from '@nestjs/common';

export type Metrics = {
  distanceMeters?: number | null;
  timerSeconds?: number | null;
  elapsedSeconds?: number | null;
  movingSeconds?: number | null;
  paceSecondsPerKm?: number | null;
  averageHeartRate?: number | null;
  maxHeartRate?: number | null;
  ascentMeters?: number | null;
  averageCadence?: number | null;
  calories?: number | null;
  startLatitude?: number | null;
  startLongitude?: number | null;
};

export function numberOrNull(value: unknown, max = 1e9): number | null {
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= max
    ? value
    : null;
}
export function coordinate(value: unknown, max: number): number | null {
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    Math.abs(value) <= max
    ? value
    : null;
}
export function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.trim()
    ? value.trim().slice(0, max)
    : null;
}
export function activityId(value: unknown): string {
  if (typeof value === 'number' && !Number.isSafeInteger(value))
    throw new BadRequestException('GARMIN_INVALID_ACTIVITY_ID');
  const id = String(value ?? '');
  if (!/^[1-9][0-9]{0,19}$/.test(id))
    throw new BadRequestException('GARMIN_INVALID_ACTIVITY_ID');
  return id;
}
export function localActivityDate(
  timestamp: number,
  offset: number | null,
): string {
  const date = new Date((timestamp + (offset ?? 0)) * 1000);
  if (offset !== null) return date.toISOString().slice(0, 10);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
export function fromSummary(s: Record<string, unknown>): Metrics {
  const pace = numberOrNull(s.averagePaceInMinutesPerKilometer, 60);
  const speed = numberOrNull(s.averageSpeedInMetersPerSecond, 30);
  return {
    distanceMeters: numberOrNull(s.distanceInMeters, 1e7),
    timerSeconds: numberOrNull(s.durationInSeconds, 2592000),
    paceSecondsPerKm:
      pace !== null && pace > 0 ? pace * 60 : speed ? 1000 / speed : null,
    averageHeartRate: numberOrNull(s.averageHeartRateInBeatsPerMinute, 300),
    maxHeartRate: numberOrNull(s.maxHeartRateInBeatsPerMinute, 300),
    ascentMeters: numberOrNull(s.totalElevationGainInMeters, 1e6),
    averageCadence: numberOrNull(s.averageRunCadenceInStepsPerMinute, 400),
    calories: numberOrNull(s.activeKilocalories, 1e6),
    startLatitude: coordinate(s.startingLatitudeInDegree, 90),
    startLongitude: coordinate(s.startingLongitudeInDegree, 180),
  };
}
export function mergeMetrics(summary: Metrics, fit: Metrics): Metrics {
  const result: Metrics = {
    distanceMeters: null,
    timerSeconds: null,
    elapsedSeconds: null,
    movingSeconds: null,
    paceSecondsPerKm: null,
    averageHeartRate: null,
    maxHeartRate: null,
    ascentMeters: null,
    averageCadence: null,
    calories: null,
    startLatitude: null,
    startLongitude: null,
    ...summary,
  };
  for (const [key, value] of Object.entries(fit))
    if (value !== null && value !== undefined) result[key] = value;
  if (!result.paceSecondsPerKm && result.distanceMeters && result.timerSeconds)
    result.paceSecondsPerKm =
      result.timerSeconds / (result.distanceMeters / 1000);
  return result;
}
export function isRunning(type: string | null): boolean {
  return (
    !!type &&
    [
      'RUNNING',
      'TRAIL_RUNNING',
      'TREADMILL_RUNNING',
      'TRACK_RUNNING',
      'INDOOR_RUNNING',
      'VIRTUAL_RUN',
      'ULTRA_RUN',
    ].includes(type.toUpperCase())
  );
}
export function extractGarminLink(sharedText: string) {
  const ids = new Set<string>();
  for (const candidate of sharedText.match(/https?:\/\/[^\s<>"']+/gi) ?? []) {
    try {
      const url = new URL(candidate.replace(/[),.;\]]+$/, ''));
      if (
        url.protocol !== 'https:' ||
        url.hostname !== 'connect.garmin.com' ||
        url.port ||
        url.username ||
        url.password
      )
        continue;
      const match = url.pathname.match(
        /^\/(?:modern\/)?activity\/([1-9][0-9]{0,19})\/?$/,
      );
      if (match) ids.add(activityId(match[1]));
    } catch {
      /* Unsupported URLs must never be fetched. */
    }
  }
  if (ids.size !== 1)
    throw new BadRequestException(
      ids.size
        ? 'GARMIN_MULTIPLE_ACTIVITY_LINKS'
        : 'GARMIN_UNSUPPORTED_ACTIVITY_LINK',
    );
  const id = [...ids][0];
  return {
    providerActivityId: id,
    url: `https://connect.garmin.com/modern/activity/${id}`,
  };
}
export function formValues(m: Metrics, rpe: number | null) {
  const pace =
    m.paceSecondsPerKm == null ? null : Math.round(m.paceSecondsPerKm);
  return {
    // Legacy pickers store km*100 and MMSS, despite their historical field names.
    distanceInMeters:
      m.distanceMeters == null ? null : Math.round(m.distanceMeters / 10),
    durationInSeconds:
      m.timerSeconds == null ? null : Math.round(m.timerSeconds),
    paceInSeconds:
      pace === null ? null : Math.floor(pace / 60) * 100 + (pace % 60),
    rpe,
  };
}
