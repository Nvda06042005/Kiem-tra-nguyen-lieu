import { CanActivate, ExecutionContext, ForbiddenException, Injectable, ServiceUnavailableException, SetMetadata, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DatabaseService, Role, UserRow } from '../database/database.service';
import { AuthService } from './auth.service';

export const ROLES_KEY = 'roles';
export const TEMP_KEY = 'allow_temp_password';
/** Route dùng được khi tài khoản còn mật khẩu tạm (xem/sửa hồ sơ, đổi mật khẩu); route khác bị chặn đến khi đổi mật khẩu */
export const AllowTempPassword = () => SetMetadata(TEMP_KEY, true);
/** Giới hạn route cho các vai trò, ví dụ @Roles('admin') */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
/** Tài khoản đang đăng nhập (do AuthGuard gắn vào request) */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): UserRow => ctx.switchToHttp().getRequest().user);

const ROLE_MESSAGE: Record<Role, string> = {
  admin: 'Chỉ quản trị viên được thực hiện thao tác này.',
  operator: 'Tài khoản chỉ xem không ghi được dữ liệu.',
  viewer: 'Bạn không có quyền thực hiện thao tác này.',
};

/** Bảo vệ route: kiểm tra Bearer token, gán req.user; kiểm tra vai trò (@Roles) và chặn tài khoản còn mật khẩu tạm. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly db: DatabaseService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const request = ctx.switchToHttp().getRequest();
    const header: string | undefined = request.headers.authorization;
    const token = header?.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : null;
    if (!this.db.ready) {
      throw new ServiceUnavailableException(
        this.db.status === 'missing_url' ? 'Máy chủ chưa được kết nối cơ sở dữ liệu (thiếu DATABASE_URL trên Render).' : 'Máy chủ đang khởi động, thử lại sau ít giây.',
      );
    }
    const user = token ? await this.auth.authenticate(token) : null;
    if (!user) throw new UnauthorizedException({ detail: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Hãy đăng nhập lại.', code: 'session_expired' });
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (roles?.length && !roles.includes(user.role)) throw new ForbiddenException(ROLE_MESSAGE[roles[roles.length - 1]] ?? ROLE_MESSAGE.viewer);
    if (user.must_change_password && !this.reflector.getAllAndOverride<boolean | undefined>(TEMP_KEY, [ctx.getHandler(), ctx.getClass()])) {
      throw new ForbiddenException({ detail: 'Hãy đặt mật khẩu mới trước khi dùng các chức năng khác.', code: 'password_change_required' });
    }
    request.user = user;
    return true;
  }
}
