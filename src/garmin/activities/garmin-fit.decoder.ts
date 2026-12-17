import { Injectable } from '@nestjs/common';
import { Metrics, coordinate, numberOrNull } from './garmin-activity.model';

type Session = Record<string, unknown>;
export function fitSession(s: Session) {
  const rawRpe = numberOrNull(s.workoutRpe, 100);
  const speed = numberOrNull(s.enhancedAvgSpeed ?? s.avgSpeed, 30);
  const metrics: Metrics = {
    distanceMeters: numberOrNull(s.totalDistance, 1e7),
    timerSeconds: numberOrNull(s.totalTimerTime, 2592000),
    elapsedSeconds: numberOrNull(s.totalElapsedTime, 2592000),
    movingSeconds: numberOrNull(s.totalMovingTime, 2592000),
    paceSecondsPerKm: speed ? 1000 / speed : null,
    averageHeartRate: numberOrNull(s.avgHeartRate, 300),
    maxHeartRate: numberOrNull(s.maxHeartRate, 300),
    ascentMeters: numberOrNull(s.totalAscent, 1e6),
    // FIT cadence can represent full strides; use the documented JSON step cadence instead.
    calories: numberOrNull(s.totalCalories, 1e6),
    startLatitude:
      typeof s.startPositionLat === 'number'
        ? coordinate(s.startPositionLat * (180 / 2147483648), 90)
        : null,
    startLongitude:
      typeof s.startPositionLong === 'number'
        ? coordinate(s.startPositionLong * (180 / 2147483648), 180)
        : null,
  };
  return {
    metrics,
    rpe: rawRpe === null ? null : rawRpe / 10,
    feel: numberOrNull(s.workoutFeel, 100),
  };
}

@Injectable()
export class GarminFitDecoder {
  private loadSdk(): Promise<typeof import('@garmin/fitsdk')> {
    // Preserve native ESM import under the API's CommonJS TypeScript compiler.
    // The SDK is explicitly included in the serverless deployment bundle.
    return (
      new Function('return import("@garmin/fitsdk")') as () => Promise<
        typeof import('@garmin/fitsdk')
      >
    )();
  }
  async decode(bytes: Buffer, expectedStart?: Date | null) {
    if (bytes.length > 4 * 1024 * 1024) throw new Error('GARMIN_FIT_TOO_LARGE');
    const { Decoder, Stream } = await this.loadSdk();
    const stream = Stream.fromBuffer(bytes);
    const decoder = new Decoder(stream);
    if (!decoder.isFIT() || !decoder.checkIntegrity())
      throw new Error('GARMIN_INVALID_FIT');
    const { messages, errors } = decoder.read({
      convertDateTimesToDates: true,
      includeUnknownData: false,
    });
    if (errors.length) throw new Error('GARMIN_INVALID_FIT');
    const sessions = (messages.sessionMesgs ?? []) as unknown as Session[];
    // Do not guess which multisport session supplied a subjective rating.
    if (sessions.length !== 1)
      throw new Error('GARMIN_FIT_UNSUPPORTED_SESSION');
    const session = sessions[0];
    if (session.sport !== 'running') throw new Error('GARMIN_FIT_NOT_RUNNING');
    if (
      expectedStart &&
      session.startTime instanceof Date &&
      Math.abs(session.startTime.getTime() - expectedStart.getTime()) > 60000
    )
      throw new Error('GARMIN_FIT_ACTIVITY_MISMATCH');
    return fitSession(session);
  }
}
