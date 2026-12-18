import { Controller, Get } from '@nestjs/common';
import { BackupService } from './backup/backup.service';
import { DatabaseService } from './database/database.service';

const VERSION = '1.0.0';

@Controller()
export class AppController {
  constructor(
    private readonly db: DatabaseService,
    private readonly backups: BackupService,
  ) {}

  @Get()
  root() {
    return { project: 'KovaNano — máy chủ API quản lý bồn nguyên liệu', status: 'online', version: VERSION, health: '/api/health' };
  }

  /**
   * Kiểm tra máy chủ (Render dùng đường dẫn này): không cần đăng nhập, không đọc dữ liệu.
   * database: ok | missing_url (chưa đặt DATABASE_URL) | starting | error (database_problem: lý do, tiếng Việt)
   * · admin_ready: đã có quản trị viên đang hoạt động
   * · backup_day: ngày (giờ Việt Nam) của bản sao lưu tự động đã có — null khi máy chủ chưa kiểm tra sao lưu từ lúc khởi động
   */
  @Get('health')
  health() {
    const commit = process.env.RENDER_GIT_COMMIT;
    return {
      status: 'healthy',
      version: VERSION,
      database: this.db.status,
      database_problem: this.db.status === 'error' ? this.db.problem : null,
      admin_ready: this.db.adminReady,
      backup_day: this.backups.lastDay,
      commit: /^[a-f0-9]{40}$/.test(commit ?? '') ? commit : null,
      time: new Date().toISOString(),
    };
  }
}
