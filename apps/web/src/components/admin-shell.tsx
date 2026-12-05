import { useQuery } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { UserAvatar } from "@/components/user-avatar";
import { ApiError, api, type ApiUser } from "@/lib/api";

const navigation = [
  { to: "/admin", label: "概览", end: true },
  { to: "/admin/users", label: "用户", end: false },
  { to: "/admin/apps", label: "应用", end: false },
  { to: "/admin/consents", label: "用户授权", end: false },
  { to: "/admin/login-logs", label: "登录日志", end: false },
  { to: "/admin/audit-logs", label: "审计日志", end: false },
  { to: "/admin/webhooks", label: "Webhook", end: false },
  { to: "/admin/keys", label: "签名密钥", end: false },
  { to: "/admin/status", label: "系统状态", end: false },
];

export function AdminShell({ children }: { children: (user: ApiUser) => ReactNode }) {
  const navigate = useNavigate();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me, retry: false });

  useEffect(() => {
    if (me.error instanceof ApiError && me.error.status === 401) {
      navigate("/login?returnTo=/admin", { replace: true });
    }
  }, [me.error, navigate]);

  if (me.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        正在验证管理员权限…
      </div>
    );
  }

  if (!me.data) {
    return null;
  }

  if (!me.data.user.isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
        <Card className="w-full max-w-md">
          <CardContent className="space-y-3 text-center">
            <Badge variant="warning">403</Badge>
            <h1 className="text-lg font-semibold text-slate-900">需要管理员权限</h1>
            <p className="text-sm text-slate-600">当前账户不是 Spark Pass 管理员。</p>
            <Link className="text-sm font-medium text-slate-800 underline" to="/account">
              返回账户中心
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link className="flex items-center gap-3" to="/admin">
            <span className="flex size-9 items-center justify-center rounded-lg bg-slate-900 text-sm font-bold text-white">
              SP
            </span>
            <div className="leading-tight">
              <p className="text-sm font-semibold text-slate-900">Spark Pass</p>
              <p className="text-xs text-slate-500">管理后台</p>
            </div>
          </Link>
          <div className="flex items-center gap-3 text-sm">
            <UserAvatar name={me.data.user.username} size="sm" src={me.data.user.avatarUrl} />
            <span className="hidden text-slate-600 sm:block">{me.data.user.username}</span>
            <Link className="text-slate-600 hover:text-slate-900" to="/account">
              返回账户
            </Link>
          </div>
        </div>
      </header>

      <div className="border-b border-slate-200 bg-white">
        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-2 sm:px-4">
          {navigation.map((item) => (
            <NavLink
              className={({ isActive }) =>
                [
                  "whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium",
                  isActive
                    ? "border-slate-900 text-slate-900"
                    : "border-transparent text-slate-500 hover:text-slate-900",
                ].join(" ")
              }
              end={item.end}
              key={item.to}
              to={item.to}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </div>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children(me.data.user)}</main>
    </div>
  );
}
