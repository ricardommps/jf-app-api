import { INestApplication } from '@nestjs/common';
import * as swaggerUi from 'swagger-ui-express';
import anthropometryContract = require('../../docs/anthropometry/openapi.json');
import { garminContract } from '../garmin/garmin.openapi';

/** Shared by the local server and the Vercel entrypoint. */
export function setupSwagger(app: INestApplication): void {
  app.getHttpAdapter().get('/api/v2/docs-json', (_req, res) => {
    res.json(anthropometryContract);
  });

  app.getHttpAdapter().get('/api/v2/garmin/docs-json', (_req, res) => {
    res.json(garminContract);
  });

  app.use(
    '/api/v2/docs',
    swaggerUi.serve,
    swaggerUi.setup(null, {
      customSiteTitle: 'Foltz — API',
      swaggerOptions: {
        urls: [
          { url: '/api/v2/docs-json', name: 'Avaliação antropométrica' },
          { url: '/api/v2/garmin/docs-json', name: 'Garmin — Conexão' },
        ],
        deepLinking: true,
        persistAuthorization: false,
        validatorUrl: null,
      },
    }),
  );
}
