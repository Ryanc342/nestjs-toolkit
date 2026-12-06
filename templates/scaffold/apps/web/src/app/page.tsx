import { Suspense } from "react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentUser } from "@/lib/server-api";
import { SignOutButton } from "./sign-out-button";

async function Session() {
  const user = await getCurrentUser();
  if (!user) {
    return (
      <CardContent className="flex flex-col gap-4">
        <p className="text-muted-foreground text-sm">尚未登录。</p>
        <Link href="/sign-in" className={buttonVariants()}>
          登录或注册
        </Link>
      </CardContent>
    );
  }
  return (
    <CardContent className="flex flex-col gap-4">
      <p className="text-sm">
        已登录：<span className="font-medium">{user.name}</span>（{user.email}）
      </p>
      <SignOutButton />
    </CardContent>
  );
}

export default function Home() {
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>App</CardTitle>
          <CardDescription>NestJS · Next.js · MySQL · Redis · better-auth</CardDescription>
        </CardHeader>
        <Suspense fallback={<CardContent className="text-muted-foreground text-sm">读取会话…</CardContent>}>
          <Session />
        </Suspense>
      </Card>
    </main>
  );
}
