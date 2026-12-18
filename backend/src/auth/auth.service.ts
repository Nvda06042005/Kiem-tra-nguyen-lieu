import { BadRequestException, ForbiddenException, HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UserRow } from '../database/database.service';
import { PublicUser, toPublic, UsersService } from '../users/users.service';
import { burnTime, verifyPassword } from './passwords';

/** Chống dò mật khẩu: sai 5 lần liên tiếp thì tạm khóa đăng nhập tài khoản đó 15 phút */
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60_000;
const WRONG = 'Tên đăng nhập hoặc mật khẩu không đúng.';

export interface Session {
  token: string;
  user: PublicUser;
}

@Injectable()
export class AuthService {
  private readonly failed = new Map<string, { count: number; until: number; last: number }>();

  constructor(
    private readonly users: UsersService,
    private readonly jwt: JwtService,
  ) {}

  issue(user: UserRow): string {
    return this.jwt.sign({ sub: user.id, ver: user.token_version });
  }

  /** Token hợp lệ, còn hạn, tài khoản còn hoạt động và chưa đổi mật khẩu / đăng xuất mọi nơi sau khi cấp token */
  async authenticate(token: string): Promise<UserRow | null> {
    let payload: { sub?: unknown; ver?: unknown };
    try {
      payload = this.jwt.verify(token);
    } catch {
      return null;
    }
    if (typeof payload.sub !== 'string') return null;
    const user = await this.users.findForSession(payload.sub);
    if (!user || !user.is_active || user.token_version !== payload.ver) return null;
    return user;
  }

  async login(username: string, password: string): Promise<Session> {
    const key = username.trim().toLowerCase();
    const now = Date.now();
    const lock = this.failed.get(key);
    if (lock && lock.until > now) {
      const minutes = Math.ceil((lock.until - now) / 60_000);
      throw new HttpException({ detail: `Sai mật khẩu quá ${MAX_FAILS} lần. Thử lại sau ${minutes} phút hoặc nhờ quản trị viên đặt lại mật khẩu.` }, HttpStatus.TOO_MANY_REQUESTS);
    }
    const user = await this.users.findByUsername(key);
    const ok = user ? await verifyPassword(password, user.password_hash) : (await burnTime(password), false);
    if (!user || !ok) {
      // lần sai cách lần trước quá 15 phút (hoặc vừa hết thời gian khóa) thì đếm lại từ đầu
      const fresh = !lock || now - lock.last > LOCK_MS || (lock.until > 0 && lock.until <= now);
      const count = (fresh ? 0 : lock.count) + 1;
      this.failed.set(key, { count, until: count >= MAX_FAILS ? now + LOCK_MS : 0, last: now });
      if (this.failed.size > 10_000) this.failed.delete(this.failed.keys().next().value!);
      throw new UnauthorizedException(WRONG);
    }
    this.failed.delete(key);
    if (!user.is_active) throw new ForbiddenException('Tài khoản đã bị khóa. Liên hệ quản trị viên.');
    await this.users.touchLogin(user.id);
    return { token: this.issue(user), user: toPublic({ ...user, last_login_at: new Date().toISOString() }) };
  }

  async changePassword(user: UserRow, current: string, next: string): Promise<Session> {
    if (!(await verifyPassword(current, user.password_hash))) throw new BadRequestException('Mật khẩu hiện tại không đúng.');
    if (current === next) throw new BadRequestException('Mật khẩu mới phải khác mật khẩu hiện tại.');
    const updated = await this.users.setOwnPassword(user, next);
    return { token: this.issue(updated), user: toPublic(updated) };
  }
}
