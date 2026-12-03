import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

import { AccountShell } from "@/components/account-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ApiError, api, type ApiSession } from "@/lib/api";

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function deviceLabel(userAgent: string | null): string {
  if (!userAgent) return "未知设备";
  if (/mobile|android|iphone/i.test(userAgent)) return "移动设备";
  if (/edg\//i.test(userAgent)) return "Microsoft Edge";
  if (/chrome\//i.test(userAgent)) return "Chrome 浏览器";
  if (/firefox\//i.test(userAgent)) return "Firefox 浏览器";
  if (/safari\//i.test(userAgent)) return "Safari 浏览器";
  return "桌面设备";
}

export function SessionsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: api.sessions });
  const revoke = useMutation({
    mutationFn: api.revokeSession,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["sessions"] });
    },
  });
  const revokeAll = useMutation({
    mutationFn: api.revokeAllSessions,
    onSuccess: () => {
      queryClient.clear();
      navigate("/login", { replace: true });
    },
  });

  useEffect(() => {
    if (revoke.error instanceof ApiError && revoke.error.status === 401) {
      navigate("/login", { replace: true });
    }
  }, [revoke.error, navigate]);

  return (
    <AccountShell active="sessions">
      {() => (
        <div className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h1 className="text-xl font-semibold text-slate-900">登录设备</h1>
              <p className="mt-1 text-sm text-slate-600">
                撤销不再使用的设备，保护账户安全。撤销当前设备会退出登录。
              </p>
            </div>
            <Button
              disabled={revokeAll.isPending}
              size="sm"
              variant="outline"
              onClick={() => {
                if (window.confirm("确定撤销全部登录会话吗？")) {
                  revokeAll.mutate();
                }
              }}
            >
              撤销全部会话
            </Button>
          </div>

          {revoke.error || revokeAll.error ? <Alert>操作失败，请刷新页面后重试。</Alert> : null}

          <Card>
            {sessions.isLoading ? (
              <CardContent className="text-sm text-slate-500">正在加载设备…</CardContent>
            ) : (
              <ul className="divide-y divide-slate-200">
                {sessions.data?.sessions.map((session: ApiSession) => (
                  <li
                    className="flex flex-col gap-3 p-6 sm:flex-row sm:items-center sm:justify-between"
                    key={session.id}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium text-slate-900">
                          {deviceLabel(session.userAgent)}
                        </p>
                        {session.current ? <Badge variant="success">当前设备</Badge> : null}
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        最近活动：{formatDate(session.lastSeenAt)}
                      </p>
                    </div>
                    <Button
                      disabled={revoke.isPending}
                      size="sm"
                      variant="ghost"
                      onClick={() => revoke.mutate(session.id)}
                    >
                      撤销
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {sessions.data?.sessions.length === 0 ? (
              <CardContent className="text-sm text-slate-500">没有活动会话。</CardContent>
            ) : null}
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>安全建议</CardTitle>
            </CardHeader>
            <CardContent className="text-sm leading-6 text-slate-600">
              如果你发现不认识的设备，请立即撤销会话并前往星火论坛修改密码。
            </CardContent>
          </Card>
        </div>
      )}
    </AccountShell>
  );
}
