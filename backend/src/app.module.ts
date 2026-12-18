import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  INestApplication,
  Logger,
  Module,
  RequestMethod,
  UnprocessableEntityException,
  ValidationError,
  ValidationPipe,
} from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import type { NextFunction, Request, Response } from 'express';
import { AppController } from './app.controller';
import { AuthController } from './auth/auth.controller';
import { AuthGuard } from './auth/auth.guard';
import { AuthService } from './auth/auth.service';
import { BackupService } from './backup/backup.service';
import { BackupsController } from './backup/backups.controller';
import { config } from './config';
import { DatabaseService } from './database/database.service';
import { EventsController } from './events/events.controller';
import { EventsService } from './events/events.service';
import { InventoryController } from './inventory/inventory.controller';
import { InventoryService } from './inventory/inventory.service';
import { UsersController } from './users/users.controller';
import { UsersService } from './users/users.service';

@Module({
  imports: [JwtModule.register({ secret: config.authSecret, signOptions: { expiresIn: config.tokenTtlHours * 3600 } })],
  controllers: [AppController, AuthController, UsersController, InventoryController, EventsController, BackupsController],
  providers: [DatabaseService, EventsService, UsersService, AuthService, AuthGuard, InventoryService, BackupService],
})
export class AppModule {}

/** Lỗi PostgreSQL → thông báo tiếng Việt (mã lỗi SQLSTATE) */
const PG_ERRORS: Record<string, [number, string]> = {
  '23505': [HttpStatus.CONFLICT, 'Mã này đã có trong dữ liệu (có thể máy khác vừa thêm). Hãy tải lại dữ liệu và kiểm tra.'],
  '23503': [HttpStatus.CONFLICT, 'Bồn hoặc nguyên liệu liên quan không còn trong dữ liệu (có thể máy khác vừa xóa). Hãy tải lại dữ liệu.'],
  '23514': [HttpStatus.UNPROCESSABLE_ENTITY, 'Dữ liệu không hợp lệ theo ràng buộc của cơ sở dữ liệu.'],
  '23502': [HttpStatus.UNPROCESSABLE_ENTITY, 'Thiếu dữ liệu bắt buộc.'],
  '22P02': [HttpStatus.UNPROCESSABLE_ENTITY, 'Dữ liệu sai định dạng.'],
  '22003': [HttpStatus.UNPROCESSABLE_ENTITY, 'Số quá lớn.'],
  '22007': [HttpStatus.UNPROCESSABLE_ENTITY, 'Thời điểm không hợp lệ.'],
  '22008': [HttpStatus.UNPROCESSABLE_ENTITY, 'Thời điểm không hợp lệ.'],
  '40001': [HttpStatus.CONFLICT, 'Dữ liệu vừa được máy khác thay đổi cùng lúc. Hãy thử lại.'],
  '40P01': [HttpStatus.CONFLICT, 'Dữ liệu vừa được máy khác thay đổi cùng lúc. Hãy thử lại.'],
  '55P03': [HttpStatus.SERVICE_UNAVAILABLE, 'Dữ liệu đang được khôi phục, thử lại sau ít giây.'],
  '57014': [HttpStatus.SERVICE_UNAVAILABLE, 'Cơ sở dữ liệu trả lời quá lâu, thử lại sau.'],
  '53300': [HttpStatus.SERVICE_UNAVAILABLE, 'Cơ sở dữ liệu đang quá tải, thử lại sau.'],
  '57P01': [HttpStatus.SERVICE_UNAVAILABLE, 'Mất kết nối cơ sở dữ liệu, thử lại sau.'],
};
/** Ràng buộc có tên → thông báo cụ thể */
const CONSTRAINTS: Record<string, string> = {
  kovanano_tanks_thresholds: 'Ngưỡng phải thỏa: 0 ≤ rất thấp ≤ thấp < mức nạp tối đa.',
  kovanano_tx_quantity: 'Số lượng giao dịch không hợp lệ (nạp/xuất > 0, điều chỉnh ≠ 0, đo kiểm ≥ 0).',
  kovanano_tanks_shape_check: 'Hình dạng bồn không hợp lệ.',
  kovanano_tx_type_check: 'Loại giao dịch không hợp lệ.',
  kovanano_materials_density_check: 'Khối lượng riêng phải trong khoảng 0 – 25 kg/L.',
  kovanano_materials_code_key: 'Mã nguyên liệu này đã có (có thể máy khác vừa thêm). Hãy tải lại dữ liệu và kiểm tra.',
  kovanano_tanks_code_key: 'Mã bồn này đã có (có thể máy khác vừa thêm). Hãy tải lại dữ liệu và kiểm tra.',
  kovanano_tx_pkey: 'Giao dịch này đã được lưu trước đó. Hãy tải lại dữ liệu.',
};

/** Lỗi trả về dạng {"detail": "...", "code"?: "..."} để giao diện hiển thị được */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  catch(exc: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    if (res.headersSent) {
      res.end();
      return;
    }
    if (exc instanceof HttpException) {
      const body = exc.getResponse();
      const detail = typeof body === 'string' ? body : ((body as { detail?: unknown }).detail ?? (body as { message?: unknown }).message ?? exc.message);
      const code = typeof body === 'object' ? (body as { code?: unknown }).code : undefined;
      res.status(exc.getStatus()).json({ detail, ...(typeof code === 'string' ? { code } : {}) });
      return;
    }
    const pg = exc as { code?: string; constraint?: string; name?: string; message?: string };
    const known = pg?.code ? PG_ERRORS[pg.code] : undefined;
    if (known) {
      res.status(known[0]).json({ detail: (pg.constraint && CONSTRAINTS[pg.constraint]) || known[1], code: `pg_${pg.code}` });
      return;
    }
    if (pg?.code === 'ECONNREFUSED' || pg?.code === 'ETIMEDOUT' || pg?.code === 'ENOTFOUND' || /Connection terminated|timeout exceeded when trying to connect/i.test(pg?.message ?? '')) {
      res.status(HttpStatus.SERVICE_UNAVAILABLE).json({ detail: 'Không kết nối được cơ sở dữ liệu, thử lại sau.' });
      return;
    }
    if ((exc as { type?: string })?.type === 'entity.too.large') {
      res.status(HttpStatus.PAYLOAD_TOO_LARGE).json({ detail: 'Dữ liệu gửi lên quá lớn.' });
      return;
    }
    if ((exc as { type?: string })?.type === 'entity.parse.failed') {
      res.status(HttpStatus.BAD_REQUEST).json({ detail: 'Dữ liệu gửi lên không phải JSON hợp lệ.' });
      return;
    }
    this.logger.error(`Lỗi không xử lý được (${pg?.name ?? 'Error'}${pg?.code ? `, ${pg.code}` : ''})`, (exc as Error)?.stack);
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ detail: 'Lỗi máy chủ, thử lại sau.' });
  }
}

/** Lỗi kiểm tra dữ liệu: 422 với thông báo đầu tiên */
function validationErrors(errors: ValidationError[]): UnprocessableEntityException {
  const first = (list: ValidationError[]): string | undefined => {
    for (const e of list) {
      const msg = Object.values(e.constraints ?? {})[0] ?? first(e.children ?? []);
      if (msg) return msg;
    }
    return undefined;
  };
  return new UnprocessableEntityException({ detail: first(errors) ?? 'Dữ liệu không hợp lệ.' });
}

/** Website được gọi API: CORS_ORIGINS và localhost (chạy thử trên máy) */
export function allowedOrigin(origin: string): boolean {
  return config.corsOrigins.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);
}

/** Cấu hình dùng chung cho main.ts và kiểm thử */
export function configureApp<T extends INestApplication>(app: T): T {
  const express = app as unknown as NestExpressApplication;
  express.disable('x-powered-by');
  // Khôi phục file sao lưu lớn gửi cả kho trong một lần: nhận thân yêu cầu tới 25 MB
  express.useBodyParser('json', { limit: '25mb' });
  app.enableCors({
    origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => cb(null, !origin || allowedOrigin(origin)),
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    maxAge: 86400,
  });
  // Nén JSON (toàn bộ dữ liệu kho); kênh cập nhật tức thì không nén để từng sự kiện đi ngay
  app.use(compression({ filter: (req: Request, res: Response) => !req.path.startsWith('/api/events') && compression.filter(req, res) }));
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.setGlobalPrefix('api', { exclude: [{ path: '/', method: RequestMethod.GET }] });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, exceptionFactory: validationErrors }));
  app.useGlobalFilters(new ErrorFilter());
  app.enableShutdownHooks();
  return app;
}
