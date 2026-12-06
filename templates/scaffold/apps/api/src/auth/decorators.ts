import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import { IS_PUBLIC } from './auth.constants.js';
import type { AuthSession } from './auth.js';

/** 跳过全局 SessionGuard，用于健康检查等公开端点。 */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** 注入当前会话（已通过 SessionGuard 校验）。 */
export const CurrentSession = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthSession =>
    (ctx.switchToHttp().getRequest<Request & { session: AuthSession }>()).session,
);
