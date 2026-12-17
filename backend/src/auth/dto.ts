import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';
import { Role, ROLES } from '../database/database.service';

const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export const USERNAME_RULE = /^[a-z0-9._-]{3,40}$/;
const USERNAME_MESSAGE = 'Tên đăng nhập 3–40 ký tự: chữ thường không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.';

export class LoginDto {
  @Transform(lower)
  @IsString({ message: 'Nhập tên đăng nhập.' })
  @Length(1, 60, { message: 'Nhập tên đăng nhập.' })
  username: string;

  @IsString({ message: 'Nhập mật khẩu.' })
  @Length(1, 200, { message: 'Nhập mật khẩu.' })
  password: string;
}

export class ChangePasswordDto {
  @IsString({ message: 'Nhập mật khẩu hiện tại.' })
  @Length(1, 200, { message: 'Nhập mật khẩu hiện tại.' })
  current_password: string;

  @IsString({ message: 'Nhập mật khẩu mới.' })
  @Length(1, 200, { message: 'Mật khẩu mới quá dài.' })
  new_password: string;
}

export class ProfileDto {
  @Transform(trim)
  @IsString({ message: 'Nhập họ tên.' })
  @Length(1, 120, { message: 'Họ tên 1–120 ký tự.' })
  full_name: string;
}

export class CreateUserDto {
  @Transform(lower)
  @IsString({ message: USERNAME_MESSAGE })
  @Matches(USERNAME_RULE, { message: USERNAME_MESSAGE })
  username: string;

  @Transform(trim)
  @IsString({ message: 'Nhập họ tên.' })
  @Length(1, 120, { message: 'Họ tên 1–120 ký tự.' })
  full_name: string;

  @IsIn(ROLES, { message: 'Vai trò không hợp lệ.' })
  role: Role;

  @IsString({ message: 'Nhập mật khẩu.' })
  @Length(1, 200, { message: 'Mật khẩu quá dài.' })
  password: string;

  @IsOptional()
  @IsBoolean()
  must_change_password?: boolean;
}

export class UpdateUserDto {
  @IsOptional()
  @Transform(trim)
  @IsString({ message: 'Nhập họ tên.' })
  @Length(1, 120, { message: 'Họ tên 1–120 ký tự.' })
  full_name?: string;

  @IsOptional()
  @IsIn(ROLES, { message: 'Vai trò không hợp lệ.' })
  role?: Role;

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;
}

export class ResetPasswordDto {
  @IsString({ message: 'Nhập mật khẩu mới.' })
  @Length(1, 200, { message: 'Mật khẩu quá dài.' })
  password: string;

  @IsOptional()
  @IsBoolean()
  must_change_password?: boolean;
}
