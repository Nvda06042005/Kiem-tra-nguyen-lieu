import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule, configureApp } from './app.module';
import { config } from './config';

async function bootstrap(): Promise<void> {
  const app = configureApp(await NestFactory.create<NestExpressApplication>(AppModule));
  if (!config.authSecretFromEnv) Logger.warn('Chưa đặt AUTH_SECRET_KEY — dùng khóa tạm, mọi phiên đăng nhập mất hiệu lực khi khởi động lại', 'Auth');
  await app.listen(config.port, '0.0.0.0');
  Logger.log(`Máy chủ KovaNano chạy tại cổng ${config.port} (API /api, cập nhật tức thì /api/events)`, 'Bootstrap');
}

bootstrap().catch((exc) => {
  Logger.error(`Không khởi động được máy chủ: ${(exc as Error).message}`, 'Bootstrap');
  process.exit(1);
});
