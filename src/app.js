import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { controller } from './notifications/controller.js';
import { middleware } from './middleware.js';
import { swagger } from './swagger.js';
export async function createApp(service, options, providers = []) {
  class AppModule {}
  Module({ controllers: [controller(service, options.accounts)], providers })(
    AppModule,
  );
  const app = await NestFactory.create(AppModule, {
    logger: false,
    abortOnError: false,
  });
  middleware(app, options);
  swagger(app);
  return app;
}
