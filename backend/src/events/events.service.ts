import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type { Response } from 'express';
import { config } from '../config';

interface Client {
  id: number;
  userId: string;
  res: Response;
}

/** Tối đa số kết nối theo dõi cùng lúc (mỗi tab đang mở là một kết nối) */
const MAX_CLIENTS = 300;
/** Máy nhận quá chậm (dữ liệu chờ gửi vượt mức này) thì ngắt; máy đó tự kết nối lại và tải lại dữ liệu */
const MAX_BUFFERED_BYTES = 8 * 1024 * 1024;

const frame = (event: string, data: unknown): string => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

/**
 * Kênh cập nhật tức thì (Server-Sent Events, GET /api/events): mỗi lần dữ liệu thay đổi, máy chủ gửi
 * các dòng vừa ghi tới mọi máy đang mở ứng dụng. Giữ kết nối bằng một dòng chú thích mỗi ~20 giây.
 */
@Injectable()
export class EventsService implements OnModuleDestroy {
  private readonly logger = new Logger('Events');
  private readonly clients = new Set<Client>();
  private seq = 0;
  private heartbeat: NodeJS.Timeout | null = null;

  get count(): number {
    return this.clients.size;
  }

  /** Mở luồng sự kiện trên `res`; trả về false nếu máy chủ đã đủ kết nối. */
  open(userId: string, res: Response, hello: unknown): boolean {
    if (this.clients.size >= MAX_CLIENTS) return false;
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    res.socket?.setNoDelay(true);
    const client: Client = { id: ++this.seq, userId, res };
    this.clients.add(client);
    res.on('close', () => this.drop(client));
    this.write(client, 'retry: 5000\n\n' + frame('hello', hello));
    if (!this.heartbeat) {
      this.heartbeat = setInterval(() => this.ping(), config.heartbeatSeconds * 1000);
      this.heartbeat.unref();
    }
    return true;
  }

  broadcast(event: string, data: unknown): void {
    if (!this.clients.size) return;
    const text = frame(event, data);
    for (const client of [...this.clients]) this.write(client, text);
  }

  /** Ngắt mọi kết nối của một tài khoản (bị khóa, bị xóa, đổi mật khẩu, đăng xuất mọi nơi) */
  disconnectUser(userId: string, reason: string): void {
    for (const client of [...this.clients]) {
      if (client.userId !== userId) continue;
      this.write(client, frame('bye', { reason }));
      this.close(client);
    }
  }

  private ping(): void {
    const text = `: ping ${Date.now()}\n\n`;
    for (const client of [...this.clients]) this.write(client, text);
  }

  private write(client: Client, text: string): void {
    try {
      if (client.res.writableEnded || client.res.destroyed) {
        this.drop(client);
        return;
      }
      client.res.write(text);
      if (client.res.writableLength > MAX_BUFFERED_BYTES) this.close(client);
    } catch {
      this.drop(client);
    }
  }

  private close(client: Client): void {
    this.drop(client);
    try {
      client.res.end();
    } catch {
      /* đã đóng */
    }
  }

  private drop(client: Client): void {
    this.clients.delete(client);
    if (!this.clients.size && this.heartbeat) {
      clearInterval(this.heartbeat);
      this.heartbeat = null;
    }
  }

  onModuleDestroy(): void {
    for (const client of [...this.clients]) this.close(client);
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    this.logger.debug('Đã đóng các kênh cập nhật tức thì');
  }
}
