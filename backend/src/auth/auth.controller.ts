import { Body, Controller, Get, HttpCode, Patch, Post, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import { DatabaseService, UserRow } from '../database/database.service';
import { toPublic, UsersService } from '../users/users.service';
import { AllowTempPassword, AuthGuard, CurrentUser } from './auth.guard';
import { AuthService } from './auth.service';
import { ChangePasswordDto, LoginDto, ProfileDto } from './dto';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
    private readonly db: DatabaseService,
  ) {}

  /** Đăng nhập bằng tên đăng nhập + mật khẩu → { token, user } */
  @Post('login')
  @HttpCode(200)
  async login(@Body() body: LoginDto) {
    if (!this.db.ready) {
      throw new ServiceUnavailableException(
        this.db.status === 'missing_url' ? 'Máy chủ chưa được kết nối cơ sở dữ liệu (thiếu DATABASE_URL trên Render).' : 'Máy chủ đang khởi động, thử lại sau ít giây.',
      );
    }
    return this.auth.login(body.username, body.password);
  }

  @Get('me')
  @UseGuards(AuthGuard)
  @AllowTempPassword()
  me(@CurrentUser() user: UserRow) {
    return { user: toPublic(user) };
  }

  /** Tự sửa họ tên hiển thị (ghi vào ô "Người thực hiện" khi ghi giao dịch) */
  @Patch('me')
  @UseGuards(AuthGuard)
  @AllowTempPassword()
  async updateMe(@CurrentUser() user: UserRow, @Body() body: ProfileDto) {
    return { user: toPublic(await this.users.updateProfile(user, body.full_name)) };
  }

  /** Đổi mật khẩu: trả về token mới; phiên trên các thiết bị khác mất hiệu lực */
  @Post('change-password')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @AllowTempPassword()
  changePassword(@CurrentUser() user: UserRow, @Body() body: ChangePasswordDto) {
    return this.auth.changePassword(user, body.current_password, body.new_password);
  }

  /** Đăng xuất trên mọi thiết bị (thiết bị này cũng phải đăng nhập lại) */
  @Post('logout-all')
  @HttpCode(204)
  @UseGuards(AuthGuard)
  @AllowTempPassword()
  async logoutAll(@CurrentUser() user: UserRow): Promise<void> {
    await this.users.revokeSessions(user);
  }
}
