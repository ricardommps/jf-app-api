import { INestApplication } from '@nestjs/common';
import * as swaggerUi from 'swagger-ui-express';
import anthropometryContract = require('../../docs/anthropometry/openapi.json');

/** Shared by the local server and the Vercel entrypoint. */
export function setupSwagger(app: INestApplication): void {
  app.getHttpAdapter().get('/api/v2/docs-json', (_req, res) => {
    res.json(anthropometryContract);
  });

  app.use(
    '/api/v2/docs',
    swaggerUi.serve,
    swaggerUi.setup(null, {
      customSiteTitle: 'Foltz — Avaliação Antropométrica',
      swaggerOptions: {
        url: '/api/v2/docs-json',
        deepLinking: true,
        persistAuthorization: false,
        validatorUrl: null,
      },
    }),
  );
}
