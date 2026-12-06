import { createAuthClient } from "better-auth/react";

// 同源调用：请求发往当前站点的 /api/auth，由 next.config.ts 转发到 NestJS。
export const authClient = createAuthClient();
