describe('Serverless API cold start', () => {
  const setup = async (
    test: (
      handler: (req: unknown, res: unknown) => Promise<unknown>,
      app: any,
      create: jest.Mock,
      server: jest.Mock,
    ) => Promise<void>,
  ) => {
    await jest.isolateModulesAsync(async () => {
      const server = jest.fn().mockReturnValue('served');
      const app = {
        getHttpAdapter: () => ({ get: jest.fn() }),
        enableCors: jest.fn(),
        use: jest.fn(),
        setGlobalPrefix: jest.fn(),
        useGlobalPipes: jest.fn(),
        init: jest.fn().mockResolvedValue(undefined),
      };
      const create = jest.fn().mockResolvedValue(app);
      jest.doMock('@nestjs/core', () => ({ NestFactory: { create } }));
      jest.doMock('@nestjs/platform-express', () => ({
        ExpressAdapter: jest.fn(),
      }));
      jest.doMock('../../app.module', () => ({ AppModule: class {} }));
      jest.doMock('express', () =>
        Object.assign(
          jest.fn(() => server),
          {
            static: jest.requireActual('express').static,
          },
        ),
      );
      const { default: handler } = await import('../../../api/index');
      await test(handler, app, create, server);
    });
  };
  afterEach(() => {
    jest.dontMock('@nestjs/core');
    jest.dontMock('@nestjs/platform-express');
    jest.dontMock('../../app.module');
    jest.dontMock('express');
  });
  it('initializes once for concurrent invocations and configures the real prefix/validation/CORS contract', async () => {
    await setup(async (handler, app, create, server) => {
      let finish: () => void;
      app.init.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      );
      const first = handler({}, {}),
        second = handler({}, {});
      await Promise.resolve();
      expect(create).toHaveBeenCalledTimes(1);
      finish();
      await Promise.all([first, second]);
      expect(app.init).toHaveBeenCalledTimes(1);
      expect(server).toHaveBeenCalledTimes(2);
      expect(app.setGlobalPrefix).toHaveBeenCalledWith('api/v2');
      expect(app.enableCors.mock.calls[0][0].allowedHeaders).toContain(
        'Idempotency-Key',
      );
      expect(
        app.useGlobalPipes.mock.calls[0][0].validatorOptions,
      ).toMatchObject({ whitelist: true, forbidNonWhitelisted: true });
    });
  });
  it('does not cache a failed cold start and allows a subsequent invocation to retry', async () => {
    await setup(async (handler, app, create, server) => {
      app.init.mockRejectedValueOnce(
        new Error('synthetic initialization failure'),
      );
      await expect(handler({}, {})).rejects.toThrow(
        'synthetic initialization failure',
      );
      await expect(handler({}, {})).resolves.toBe('served');
      expect(create).toHaveBeenCalledTimes(2);
      expect(jest.requireMock('express')).toHaveBeenCalledTimes(2);
      expect(server).toHaveBeenCalledTimes(1);
    });
  });
});
