import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { AuthGuard, CurrentUser, Roles } from '../auth/auth.guard';
import { CreateUserDto, ResetPasswordDto, UpdateUserDto } from '../auth/dto';
import { UserRow } from '../database/database.service';
import { UsersService } from './users.service';

/** Quản lý tài khoản — chỉ quản trị viên */
@Controller('users')
@UseGuards(AuthGuard)
@Roles('admin')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  async list() {
    return { users: await this.users.list() };
  }

  @Post()
  async create(@Body() body: CreateUserDto) {
    return { user: await this.users.create(body) };
  }

  @Patch(':id')
  async update(@CurrentUser() actor: UserRow, @Param('id') id: string, @Body() body: UpdateUserDto) {
    return { user: await this.users.update(actor, id, body) };
  }

  @Post(':id/password')
  @HttpCode(200)
  async resetPassword(@CurrentUser() actor: UserRow, @Param('id') id: string, @Body() body: ResetPasswordDto) {
    return { user: await this.users.resetPassword(actor, id, body.password, body.must_change_password ?? true) };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() actor: UserRow, @Param('id') id: string): Promise<void> {
    await this.users.remove(actor, id);
  }
}
