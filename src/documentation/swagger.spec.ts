import { INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import * as request from 'supertest';
import { setupSwagger } from './swagger';
import * as contract from '../../docs/anthropometry/openapi.json';

@Module({})
class DocumentationTestModule {}

describe('Swagger UI', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await NestFactory.create(DocumentationTestModule, { logger: false });
    app.setGlobalPrefix('api/v2');
    setupSwagger(app);
    await app.init();
  });
  afterAll(async () => app.close());

  it('serves the UI and its local assets without database access or a CDN', async () => {
    const server = app.getHttpServer();
    await request(server).get('/api/v2/docs').expect(301);
    const html = await request(server)
      .get('/api/v2/docs/')
      .expect(200)
      .expect('Content-Type', /html/);
    expect(html.text).toContain('id="swagger-ui"');
    expect(html.text).toContain('./swagger-ui-bundle.js');
    expect(html.text).not.toMatch(/https?:\/\/(unpkg|cdn)/);
    await request(server)
      .get('/api/v2/docs/swagger-ui.css')
      .expect(200)
      .expect('Content-Type', /css/);
    await request(server)
      .get('/api/v2/docs/swagger-ui-bundle.js')
      .expect(200)
      .expect('Content-Type', /javascript/);
    const init = await request(server)
      .get('/api/v2/docs/swagger-ui-init.js')
      .expect(200);
    expect(init.text).toContain('/api/v2/docs-json');
    expect(init.text).toContain('/api/v2/garmin/docs-json');
    expect(init.text).toContain('"persistAuthorization": false');
    expect(init.text).toContain('"validatorUrl": null');
  });

  it('serves the Garmin contract independently without changing the anthropometry API base', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v2/garmin/docs-json')
      .expect(200);
    expect(response.body.servers).toEqual([{ url: '/api/v2' }]);
    expect(response.body.paths['/garmin/connect'].post.security).toEqual([
      { bearerAuth: [] },
    ]);
    expect(response.body.paths['/garmin/callback'].get.security).toEqual([]);
  });

  it('serves the exact existing contract including the API base URL and JWT scheme', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v2/docs-json')
      .expect(200)
      .expect('Content-Type', /json/);
    expect(response.body).toEqual(contract);
    expect(response.body.servers).toEqual([{ url: '/api/v2/anthropometry' }]);
    expect(response.body.components.securitySchemes.bearerAuth).toMatchObject({
      type: 'http',
      scheme: 'bearer',
    });
  });
});
