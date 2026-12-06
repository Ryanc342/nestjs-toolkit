import "server-only";
import { cookies } from "next/headers";

const apiUrl = process.env.API_URL ?? "http://127.0.0.1:3001";

export type CurrentUser = { id: string; email: string; name: string };

/** 在服务端组件中读取当前用户：转发浏览器 Cookie 给 NestJS，未登录时返回 null。 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const cookieHeader = (await cookies()).toString();
  const res = await fetch(`${apiUrl}/api/me`, {
    headers: { cookie: cookieHeader },
    cache: "no-store",
  });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`GET /api/me failed with ${res.status}`);
  return (await res.json()) as CurrentUser;
}
