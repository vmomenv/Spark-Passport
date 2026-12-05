import { Link } from "react-router-dom";

import { AccountShell } from "@/components/account-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { UserAvatar } from "@/components/user-avatar";

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", { dateStyle: "long" }).format(new Date(value));
}

export function AccountPage() {
  return (
    <AccountShell active="overview">
      {(user) => (
        <div className="space-y-6">
          <Card>
            <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-center gap-4">
                <UserAvatar name={user.username} size="lg" src={user.avatarUrl} />
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">账户</p>
                  <h1 className="mt-1 text-2xl font-semibold text-slate-900">{user.username}</h1>
                  <p className="mt-1 text-sm text-slate-600">{user.email}</p>
                </div>
              </div>
              <Badge variant="success">已登录</Badge>
            </CardContent>
            <div className="grid gap-4 border-t border-slate-200 p-6 text-sm sm:grid-cols-3">
              <div>
                <p className="text-slate-500">邮箱状态</p>
                <p className="mt-1 font-medium text-slate-900">
                  {user.emailVerified ? "已验证" : "未验证"}
                </p>
              </div>
              <div>
                <p className="text-slate-500">身份来源</p>
                <p className="mt-1 font-medium text-slate-900">Flarum</p>
              </div>
              <div>
                <p className="text-slate-500">加入时间</p>
                <p className="mt-1 font-medium text-slate-900">{formatDate(user.createdAt)}</p>
              </div>
            </div>
          </Card>

          <div className="grid gap-4 sm:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>授权应用</CardTitle>
                <p className="mt-1 text-sm text-slate-600">
                  查看哪些应用可以使用你的星火身份，并随时撤销授权。
                </p>
              </CardHeader>
              <CardContent>
                <Link
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                  to="/account/applications"
                >
                  管理授权应用
                </Link>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>登录设备</CardTitle>
                <p className="mt-1 text-sm text-slate-600">
                  检查当前登录会话，撤销不再使用的设备。
                </p>
              </CardHeader>
              <CardContent>
                <Link
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                  to="/account/sessions"
                >
                  管理登录设备
                </Link>
              </CardContent>
            </Card>
          </div>

          <p className="text-xs leading-5 text-slate-500">
            用户名、邮箱与头像以星火论坛为准。修改资料请前往星火论坛。
          </p>
        </div>
      )}
    </AccountShell>
  );
}
