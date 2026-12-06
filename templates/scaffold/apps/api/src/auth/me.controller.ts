import { Controller, Get } from '@nestjs/common';
import type { AuthSession } from './auth.js';
import { CurrentSession } from './decorators.js';

@Controller('me')
export class MeController {
  @Get()
  me(@CurrentSession() session: AuthSession) {
    const { id, email, name } = session.user;
    return { id, email, name };
  }
}
