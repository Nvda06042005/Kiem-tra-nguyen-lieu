import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { AuthGuard, CurrentUser, Roles } from '../auth/auth.guard';
import { UserRow } from '../database/database.service';
import { InventoryService } from './inventory.service';

@Controller('data')
@UseGuards(AuthGuard)
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  /** Toàn bộ dữ liệu kho: nguyên liệu, bồn, giao dịch, thông số dùng chung, số thứ tự thay đổi mới nhất */
  @Get()
  snapshot() {
    return this.inventory.snapshot();
  }

  /** Đối chiếu số thứ tự dữ liệu khi kênh cập nhật tức thì tạm gián đoạn. */
  @Get('version')
  async version() {
    return { version: await this.inventory.currentVersion() };
  }

  /** Ghi một kế hoạch thay đổi { materials|tanks|tx: { insert, update, delete }, settings } trong một giao dịch */
  @Post('apply')
  @HttpCode(200)
  @Roles('admin', 'operator')
  apply(@CurrentUser() user: UserRow, @Body() body: unknown) {
    return this.inventory.apply(user, body);
  }
}
