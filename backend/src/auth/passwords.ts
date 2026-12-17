/** Mật khẩu: chỉ lưu bản băm bcrypt (không ai xem lại được mật khẩu gốc). */
import { BadRequestException } from '@nestjs/common';
import { compare, hash } from 'bcryptjs';
import { config } from '../config';

export const MIN_PASSWORD_LENGTH = 6; // giao diện: minPassword trong frontend/js/config.js
const MAX_PASSWORD_BYTES = 72; // giới hạn của bcrypt

/** Lý do mật khẩu chưa đạt (tiếng Việt), hoặc null nếu dùng được */
export function passwordProblem(password: unknown, username?: string): string | null {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) return `Mật khẩu cần ít nhất ${MIN_PASSWORD_LENGTH} ký tự.`;
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) return 'Mật khẩu quá dài (tối đa 72 byte — chữ có dấu chiếm 2–3 byte mỗi chữ).';
  if (!password.trim()) return 'Mật khẩu không được chỉ có khoảng trắng.';
  if (username && password.trim().toLowerCase() === username.trim().toLowerCase()) return 'Mật khẩu không được trùng tên đăng nhập.';
  return null;
}

export async function hashPassword(password: string, username?: string): Promise<string> {
  const problem = passwordProblem(password, username);
  if (problem) throw new BadRequestException(problem);
  return hash(password, config.bcryptRounds);
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (typeof password !== 'string' || !/^\$2[aby]\$/.test(stored)) return false;
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) return false;
  return compare(password, stored);
}

let dummy: Promise<string> | null = null;
/** So với một bản băm giả khi không có tài khoản, để thời gian trả lời không lộ tên đăng nhập nào tồn tại. */
export async function burnTime(password: string): Promise<void> {
  dummy ??= hash('kovanano-khong-co-tai-khoan', config.bcryptRounds);
  await compare(String(password).slice(0, 72), await dummy);
}
