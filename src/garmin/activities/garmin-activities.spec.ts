import { execFileSync } from 'child_process';
import { resolve } from 'path';
import {
  extractGarminLink,
  formValues,
  fromSummary,
  localActivityDate,
  mergeMetrics,
} from './garmin-activity.model';
import { fitSession } from './garmin-fit.decoder';
import { validateFileCallback } from './garmin-ingestion.service';

describe('Garmin activity data boundaries', () => {
  it('converts FIT RPE, keeps feel separate and never invents a comment', () => {
    expect(fitSession({ workoutRpe: 70, workoutFeel: 80 })).toMatchObject({
      rpe: 7,
      feel: 80,
    });
    expect(fitSession({ workoutRpe: 65 })).toMatchObject({
      rpe: 6.5,
      feel: null,
    });
    expect(fitSession({ workoutRpe: 0 })).toMatchObject({ rpe: 0 });
    expect(fitSession({ workoutRpe: 255, workoutFeel: 255 })).toMatchObject({
      rpe: null,
      feel: null,
    });
    expect(fitSession({ workoutFeel: 70 })).toMatchObject({
      rpe: null,
      feel: 70,
    });
  });
  it('keeps absent metrics null, including form values', () => {
    expect(formValues(fromSummary({}), null)).toEqual({
      distanceInMeters: null,
      durationInSeconds: null,
      paceInSeconds: null,
      rpe: null,
    });
    expect(
      formValues(
        mergeMetrics(
          fromSummary({
            distanceInMeters: 10000,
            durationInSeconds: 2230,
            averagePaceInMinutesPerKilometer: 3 + 43 / 60,
          }),
          {},
        ),
        7,
      ),
    ).toEqual({
      distanceInMeters: 1000,
      durationInSeconds: 2230,
      paceInSeconds: 343,
      rpe: 7,
    });
  });
  it('uses the activity timezone across midnight and year boundaries', () => {
    const time = Date.parse('2027-01-01T01:00:00Z') / 1000;
    expect(localActivityDate(time, -10800)).toBe('2026-12-31');
    expect(localActivityDate(time, null)).toBe('2026-12-31');
    expect(localActivityDate(time, 3600)).toBe('2027-01-01');
  });
  it('resolves shared text without retaining share credentials', () => {
    expect(
      extractGarminLink(
        'Veja minha corrida! https://connect.garmin.com/modern/activity/12345678901?share_unique_id=private.',
      ),
    ).toEqual({
      providerActivityId: '12345678901',
      url: 'https://connect.garmin.com/modern/activity/12345678901',
    });
  });
  it.each([
    'http://connect.garmin.com/modern/activity/12',
    'https://evil.com/modern/activity/12',
    'https://connect.garmin.com.evil.com/modern/activity/12',
    'https://connect.garmin.com/modern/activity/12 https://connect.garmin.com/modern/activity/13',
  ])('rejects ambiguous or unsupported shared links: %s', (text) => {
    expect(() => extractGarminLink(text)).toThrow();
  });
  it.each([
    'http://apis.garmin.com/wellness-api/rest/activityFile?id=a&token=b',
    'https://127.0.0.1/wellness-api/rest/activityFile?id=a&token=b',
    'https://apis.garmin.com/other?id=a&token=b',
    'https://apis.garmin.com/wellness-api/rest/activityFile?id=a',
  ])('rejects unsafe download URL: %s', (url) => {
    expect(() => validateFileCallback(url)).toThrow();
  });
  it('decodes a real synthetic binary FIT with official SDK under native Node ESM', () => {
    const script = `
     const { Encoder, Profile } = require('@garmin/fitsdk');
     const { GarminFitDecoder } = require('./src/garmin/activities/garmin-fit.decoder');
     (async()=>{
       const encoder=new Encoder();
       const start=new Date('2026-12-16T10:00:00Z');
       encoder.writeMesg({mesgNum:18,sport:'running',startTime:start,totalDistance:10000,totalTimerTime:3000,workoutRpe:65,workoutFeel:80});
       const bytes=Buffer.from(encoder.close());
       const decoder=new GarminFitDecoder();
       const decoded=await decoder.decode(bytes,start);
       if(decoded.rpe!==6.5 || decoded.feel!==80 || decoded.metrics.distanceMeters!==10000) throw Error('Incorrect FIT decoding');
       try {await decoder.decode(bytes,new Date('2026-12-17T10:00:00Z'));throw Error('expected mismatch');} catch(e) {if(e.message!=='GARMIN_FIT_ACTIVITY_MISMATCH') throw e;}
       bytes[20]^=1;
       try {await decoder.decode(bytes);throw Error('expected invalid CRC');} catch(e) {if(e.message!=='GARMIN_INVALID_FIT') throw e;}
       process.stdout.write('ok');
     })().catch(()=>process.exit(1));`;
    expect(
      execFileSync(process.execPath, ['-r', 'ts-node/register', '-e', script], {
        cwd: resolve(__dirname, '../../..'),
        env: { ...process.env, TS_NODE_TRANSPILE_ONLY: '1' },
        timeout: 20000,
      }).toString(),
    ).toBe('ok');
  }, 25000);
});
