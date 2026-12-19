import { Controller, Get, Header, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { AuthGuard, Roles } from '../auth/auth.guard';
import { config } from '../config';
import { BackupService } from './backup.service';

/** Bản sao lưu tự động mỗi ngày — chỉ quản trị viên xem, tải và khôi phục */
@Controller('backups')
@UseGuards(AuthGuard)
@Roles('admin')
export class BackupsController {
  constructor(private readonly backups: BackupService) {}

  /** Danh sách bản sao lưu (mới nhất trước), số bản máy chủ giữ lại và giới hạn dung lượng (MB, 0 = không giới hạn) */
  @Get()
  async list() {
    return { backups: await this.backups.list(), keep: config.backupKeep, max_mb: config.backupMaxMb, min_keep: config.backupMinKeep };
  }

  /** Sao lưu ngay dữ liệu hiện tại (thay bản của hôm nay) */
  @Post()
  @HttpCode(201)
  async now() {
    return { backup: await this.backups.backupNow() };
  }

  /** Nội dung một bản sao lưu: dữ liệu kho dạng dòng như GET /api/data, kèm app, kind, day, createdAt */
  @Get(':day')
  @Header('Content-Type', 'application/json; charset=utf-8')
  read(@Param('day') day: string) {
    return this.backups.read(day);
  }
}
