import { setupSwagger } from '../src/documentation/swagger';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import * as bodyParser from 'body-parser';
import express = require('express');

import { AppModule } from '../src/app.module';

const allowedOrigins = [
  'https://jf-app.vercel.app',
  'https://jfassessoria.vercel.app',
  'http://localhost:3000',
];

let initialization: Promise<ReturnType<typeof express>> | undefined;

async function bootstrap() {
  const server = express();
  const app = await NestFactory.create(AppModule, new ExpressAdapter(server), {
    bodyParser: false,
  });

  app.enableCors({
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'authorization',
      'Idempotency-Key',
      'idempotency-key',
    ],
    credentials: false,
    optionsSuccessStatus: 204,
  });

  app.use(
    bodyParser.json({
      limit: '2mb',
      verify: (req: any, _res, buf) => {
        req.rawBody = buf;
      },
    }),
  );

  app.use(bodyParser.urlencoded({ extended: true }));

  app.setGlobalPrefix('api/v2');
  setupSwagger(app);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  await app.init();
  return server;
}

export default async function handler(req: any, res: any) {
  if (!initialization) {
    initialization = bootstrap().catch((error) => {
      initialization = undefined;
      throw error;
    });
  }
  const server = await initialization;
  return server(req, res);
}
