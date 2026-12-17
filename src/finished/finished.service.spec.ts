import { BadRequestException, ConflictException } from '@nestjs/common';
import { FinishedService } from './finished.service';
import { FinishedEntity } from '../entities/finished.entity';
import { IsNull, Not } from 'typeorm';

describe('Manual workout completion after Garmin integration', () => {
  let service: FinishedService;
  let workout: any;
  let transactionalFinished: any;
  let transactionalWorkouts: any;
  let notify: jest.SpyInstance;

  beforeEach(() => {
    workout = { id: 'synthetic-workout', finished: true, running: false };
    transactionalFinished = {
      findOne: jest.fn().mockResolvedValue(null),
      save: jest
        .fn()
        .mockImplementation(async (payload) => ({ id: 42, ...payload })),
    };
    transactionalWorkouts = {
      findOne: jest.fn().mockImplementation(async () => ({ ...workout })),
      save: jest.fn().mockResolvedValue(undefined),
    };
    const repository = {
      findOne: jest.fn().mockResolvedValue(null),
      manager: {
        transaction: jest.fn(async (callback) =>
          callback({
            getRepository: (entity) =>
              entity === FinishedEntity
                ? transactionalFinished
                : transactionalWorkouts,
          }),
        ),
      },
    };
    service = new FinishedService(
      repository as any,
      {
        findOne: jest.fn().mockImplementation(async () => ({ ...workout })),
      } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
    notify = jest
      .spyOn(service, 'notifyTeacherWhenStudentCompletesRunningWorkouts')
      .mockResolvedValue(undefined);
  });

  it.each([false, true])(
    'allows another manual execution of a completed workout (running=%s)',
    async (running) => {
      workout.running = running;
      const payload = {
        workoutsId: workout.id,
        executionDay: '2026-12-17',
        durationInSeconds: 3600,
        rpe: 3,
      };
      const result = await service.createFinished(payload, 2);
      expect(result).toMatchObject({ id: 42, ...payload });
      expect(transactionalWorkouts.findOne).toHaveBeenCalledWith({
        where: { id: workout.id },
        lock: { mode: 'pessimistic_write' },
      });
      expect(transactionalFinished.findOne).toHaveBeenCalledWith({
        where: { workoutsId: workout.id, garminActivityId: Not(IsNull()) },
      });
      expect(notify).toHaveBeenCalledTimes(1);
    },
  );

  it('allows the first execution of a pending workout', async () => {
    workout.finished = false;
    await service.createFinished({ workoutsId: workout.id }, 2);
    expect(transactionalWorkouts.save).toHaveBeenCalledWith(
      expect.objectContaining({ finished: true }),
    );
    expect(transactionalFinished.save).toHaveBeenCalledTimes(1);
  });

  it('preserves a Garmin-linked completion even if the workout flag is stale', async () => {
    workout.finished = false;
    transactionalFinished.findOne.mockResolvedValue({
      id: 41,
      garminActivityId: 'synthetic-activity',
    });
    await expect(
      service.createFinished({ workoutsId: workout.id }, 2),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(transactionalFinished.save).not.toHaveBeenCalled();
    expect(transactionalWorkouts.save).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it.each([{ source: 'garmin' }, { garminActivityId: 'synthetic-activity' }])(
    'rejects Garmin linkage through the manual endpoint: %j',
    async (fields) => {
      await expect(
        service.createFinished({ workoutsId: workout.id, ...fields }, 2),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(transactionalFinished.save).not.toHaveBeenCalled();
    },
  );
});
