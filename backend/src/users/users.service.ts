import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { hashPassword } from '../auth/passwords';
import { DatabaseService, Role, USER_COLUMNS, UserRow } from '../database/database.service';
import { EventsService } from '../events/events.service';

/** Tài khoản trả về cho giao diện: không có bản băm mật khẩu, số phiên bản phiên đăng nhập */
export type PublicUser = Omit<UserRow, 'password_hash' | 'token_version'>;
export const toPublic = ({ password_hash: _hash, token_version: _version, ...user }: UserRow): PublicUser => user;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Kiểm tra phiên đăng nhập dùng lại bản ghi tài khoản vừa đọc trong chừng này thời gian (xem findForSession) */
const SESSION_CACHE_MS = 30_000;

export interface NewUser {
  username: string;
  full_name: string;
  role: Role;
  password: string;
  must_change_password?: boolean;
}

export interface UserPatch {
  full_name?: string;
  role?: Role;
  is_active?: boolean;
}

@Injectable()
export class UsersService {
  private readonly sessionCache = new Map<string, { user: UserRow; at: number }>();
  /** Tăng mỗi khi một tài khoản thay đổi: lượt đọc bắt đầu trước thay đổi đó không được ghi vào bộ nhớ */
  private sessionEpoch = 0;

  constructor(
    private readonly db: DatabaseService,
    private readonly events: EventsService,
  ) {}

  async findById(id: string): Promise<UserRow | null> {
    if (!UUID.test(id)) return null;
    const rows = await this.db.query<UserRow>(`SELECT ${USER_COLUMNS} FROM public.kovanano_users WHERE id = $1`, [id]);
    return rows[0] ?? null;
  }

  /**
   * Tài khoản để kiểm tra phiên ở mỗi yêu cầu: nhớ trong SESSION_CACHE_MS để khỏi hỏi cơ sở dữ liệu mỗi lần (ở xa máy chủ,
   * ~170 ms mỗi lượt). Mọi thay đổi tài khoản qua API (khóa, đổi vai trò, đổi/đặt lại mật khẩu, đăng xuất mọi nơi, xóa) xóa
   * bản nhớ ngay nên có hiệu lực tức thì; sửa thẳng bằng SQL thì có hiệu lực sau tối đa 30 giây.
   */
  async findForSession(id: string): Promise<UserRow | null> {
    const hit = this.sessionCache.get(id);
    if (hit && Date.now() - hit.at < SESSION_CACHE_MS) return hit.user;
    const epoch = this.sessionEpoch;
    const user = await this.findById(id);
    if (user && epoch === this.sessionEpoch) {
      if (this.sessionCache.size >= 1000) this.sessionCache.clear();
      this.sessionCache.set(id, { user, at: Date.now() });
    } else {
      this.sessionCache.delete(id);
    }
    return user;
  }

  /** Tài khoản vừa đổi: bỏ bản nhớ dùng cho kiểm tra phiên */
  private forget(id: string): void {
    this.sessionEpoch += 1;
    this.sessionCache.delete(id);
  }

  async findByUsername(username: string): Promise<UserRow | null> {
    const rows = await this.db.query<UserRow>(`SELECT ${USER_COLUMNS} FROM public.kovanano_users WHERE username = $1`, [username.trim().toLowerCase()]);
    return rows[0] ?? null;
  }

  async list(): Promise<PublicUser[]> {
    const rows = await this.db.query<UserRow>(`SELECT ${USER_COLUMNS} FROM public.kovanano_users ORDER BY is_active DESC, role, username`);
    return rows.map(toPublic);
  }

  async create(input: NewUser): Promise<PublicUser> {
    const hash = await hashPassword(input.password, input.username);
    try {
      const [row] = await this.db.query<UserRow>(
        `INSERT INTO public.kovanano_users (username, full_name, role, password_hash, must_change_password)
         VALUES ($1, $2, $3, $4, $5) RETURNING ${USER_COLUMNS}`,
        [input.username, input.full_name.trim(), input.role, hash, input.must_change_password ?? true],
      );
      return toPublic(row);
    } catch (exc) {
      if ((exc as { code?: string }).code === '23505') throw new ConflictException(`Tên đăng nhập "${input.username}" đã có.`);
      throw exc;
    }
  }

  private async require(id: string): Promise<UserRow> {
    const user = await this.findById(id);
    if (!user) throw new NotFoundException('Không tìm thấy tài khoản.');
    return user;
  }

  /** Không để hệ thống mất quản trị viên cuối cùng đang hoạt động */
  private async ensureOtherAdmin(user: UserRow, what: string): Promise<void> {
    if (user.role !== 'admin' || !user.is_active) return;
    const [{ n }] = await this.db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM public.kovanano_users WHERE role = 'admin' AND is_active AND id <> $1",
      [user.id],
    );
    if (!n) throw new BadRequestException(`Không thể ${what} quản trị viên cuối cùng. Hãy cấp quyền quản trị cho một tài khoản khác trước.`);
  }

  async update(actor: UserRow, id: string, patch: UserPatch): Promise<PublicUser> {
    const user = await this.require(id);
    const self = user.id === actor.id;
    if (self && patch.role !== undefined && patch.role !== user.role) throw new ForbiddenException('Không tự đổi vai trò của chính mình.');
    if (self && patch.is_active === false) throw new ForbiddenException('Không tự khóa tài khoản đang dùng.');
    if (patch.role !== undefined && patch.role !== 'admin') await this.ensureOtherAdmin(user, 'đổi vai trò của');
    if (patch.is_active === false) await this.ensureOtherAdmin(user, 'khóa');
    const locked = patch.is_active === false && user.is_active;
    const [row] = await this.db.query<UserRow>(
      `UPDATE public.kovanano_users SET
         full_name = COALESCE($2, full_name),
         role = COALESCE($3, role),
         is_active = COALESCE($4, is_active),
         token_version = token_version + CASE WHEN $5 THEN 1 ELSE 0 END,
         updated_at = now()
       WHERE id = $1 RETURNING ${USER_COLUMNS}`,
      [id, patch.full_name?.trim() ?? null, patch.role ?? null, patch.is_active ?? null, locked],
    );
    this.forget(id);
    if (locked) this.events.disconnectUser(id, 'Tài khoản đã bị khóa.');
    return toPublic(row);
  }

  async remove(actor: UserRow, id: string): Promise<void> {
    const user = await this.require(id);
    if (user.id === actor.id) throw new ForbiddenException('Không tự xóa tài khoản đang dùng.');
    await this.ensureOtherAdmin(user, 'xóa');
    await this.db.query('DELETE FROM public.kovanano_users WHERE id = $1', [id]);
    this.forget(id);
    this.events.disconnectUser(id, 'Tài khoản đã bị xóa.');
  }

  /** Quản trị viên đặt lại mật khẩu: mọi phiên cũ của tài khoản mất hiệu lực */
  async resetPassword(actor: UserRow, id: string, password: string, mustChange = true): Promise<PublicUser> {
    const user = await this.require(id);
    if (user.id === actor.id) throw new BadRequestException('Đổi mật khẩu của chính mình ở trang Tài khoản (cần nhập mật khẩu hiện tại).');
    const hash = await hashPassword(password, user.username);
    const [row] = await this.db.query<UserRow>(
      `UPDATE public.kovanano_users SET password_hash = $2, must_change_password = $3, token_version = token_version + 1, updated_at = now()
       WHERE id = $1 RETURNING ${USER_COLUMNS}`,
      [id, hash, mustChange],
    );
    this.forget(id);
    this.events.disconnectUser(id, 'Mật khẩu đã được đặt lại.');
    return toPublic(row);
  }

  /** Người dùng tự đổi mật khẩu: các phiên khác mất hiệu lực, phiên hiện tại nhận token mới */
  async setOwnPassword(user: UserRow, password: string): Promise<UserRow> {
    const hash = await hashPassword(password, user.username);
    const [row] = await this.db.query<UserRow>(
      `UPDATE public.kovanano_users SET password_hash = $2, must_change_password = false, token_version = token_version + 1, updated_at = now()
       WHERE id = $1 RETURNING ${USER_COLUMNS}`,
      [user.id, hash],
    );
    this.forget(user.id);
    this.events.disconnectUser(user.id, 'Mật khẩu vừa được đổi.');
    return row;
  }

  async updateProfile(user: UserRow, fullName: string): Promise<UserRow> {
    const [row] = await this.db.query<UserRow>(
      `UPDATE public.kovanano_users SET full_name = $2, updated_at = now() WHERE id = $1 RETURNING ${USER_COLUMNS}`,
      [user.id, fullName.trim()],
    );
    this.forget(user.id);
    return row;
  }

  /** Đăng xuất trên mọi thiết bị */
  async revokeSessions(user: UserRow): Promise<void> {
    await this.db.query('UPDATE public.kovanano_users SET token_version = token_version + 1, updated_at = now() WHERE id = $1', [user.id]);
    this.forget(user.id);
    this.events.disconnectUser(user.id, 'Đã đăng xuất trên mọi thiết bị.');
  }

  async touchLogin(id: string): Promise<void> {
    await this.db.query('UPDATE public.kovanano_users SET last_login_at = now() WHERE id = $1', [id]);
    this.forget(id);
  }
}
