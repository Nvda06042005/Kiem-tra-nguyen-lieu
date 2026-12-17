import { Controller, Get, Res, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard, CurrentUser } from '../auth/auth.guard';
import { UserRow } from '../database/database.service';
import { InventoryService } from '../inventory/inventory.service';
import { EventsService } from './events.service';

/**
 * GET /api/events — luồng Server-Sent Events. Trình duyệt mở bằng fetch kèm header Authorization.
 * Sự kiện: hello {version} · change {version, by, rows, deleted, settings?} · resync {version} · bye {reason}
 */
@Controller('events')
@UseGuards(AuthGuard)
export class EventsController {
  constructor(
    private readonly events: EventsService,
    private readonly inventory: InventoryService,
  ) {}

  @Get()
  async stream(@CurrentUser() user: UserRow, @Res() res: Response): Promise<void> {
    const version = await this.inventory.currentVersion();
    if (!this.events.open(user.id, res, { version, user: user.id })) {
      throw new ServiceUnavailableException('Máy chủ đang có quá nhiều kết nối, thử lại sau.');
    }
  }
}
