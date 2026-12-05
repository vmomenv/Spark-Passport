import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";

import { AdminShell } from "@/components/admin-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { UserAvatar } from "@/components/user-avatar";
import { api } from "@/lib/api";

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(value),
  );
}

export function AdminUserDetailPage() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const user = useQuery({
    queryKey: ["admin", "user", id],
    queryFn: () => api.admin.user(id),
    enabled: id.length > 0,
  });

  const update = useMutation({
    mutationFn: (isAdmin: boolean) => api.admin.updateUser(id, { isAdmin }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "user", id] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
    },
  });

  const revokeSessions = useMutation({
    mutationFn: () => api.admin.revokeUserSessions(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "user", id] });
    },
  });

  return (
    <AdminShell>
      {() => (
        <div className="space-y-5">
          <Link className="text-sm text-slate-600 hover:text-slate-900" to="/admin/users">
            ← 返回用户列表
          </Link>

          {user.error ? <Alert>加载用户失败。</Alert> : null}
          {update.error || revokeSessions.error ? <Alert>操作失败，请稍后重试。</Alert> : null}

          {user.data ? (
            <>
              <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex items-center gap-4">
                    <UserAvatar
                      name={user.data.user.username}
                      size="lg"
                      src={user.data.user.avatarUrl}
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <CardTitle>{user.data.user.username}</CardTitle>
                        {user.data.user.isAdmin ? <Badge variant="warning">管理员</Badge> : null}
                        <Badge variant={user.data.user.status === "active" ? "success" : "neutral"}>
                          {user.data.user.status}
                        </Badge>
                      </div>
                      <p className="mt-1 text-sm text-slate-600">{user.data.user.email}</p>
                      <p className="mt-1 text-xs text-slate-500">用户 ID：{user.data.user.id}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      disabled={update.isPending}
                      size="sm"
                      variant="outline"
                      onClick={() => update.mutate(!user.data!.user.isAdmin)}
                    >
                      {user.data.user.isAdmin ? "取消管理员" : "设为管理员"}
                    </Button>
                    <Button
                      disabled={revokeSessions.isPending}
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        if (window.confirm("确定撤销该用户全部会话与 OIDC Token 吗？")) {
                          revokeSessions.mutate();
                        }
                      }}
                    >
                      撤销全部会话
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <p className="text-slate-500">邮箱验证</p>
                    <p className="mt-1 font-medium">
                      {user.data.user.emailVerified ? "已验证" : "未验证"}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">注册时间</p>
                    <p className="mt-1 font-medium">{formatDate(user.data.user.createdAt)}</p>
                  </div>
                  <div>
                    <p className="text-slate-500">Flarum ID</p>
                    <p className="mt-1 font-medium">
                      {user.data.user.externalIdentities[0]?.externalId ?? "未映射"}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">最近同步</p>
                    <p className="mt-1 font-medium">
                      {formatDate(user.data.user.externalIdentities[0]?.syncedAt ?? null)}
                    </p>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>登录会话</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="divide-y divide-slate-200">
                    {user.data.user.sessions.map((session) => (
                      <div
                        className="flex flex-col gap-1 p-4 text-sm sm:flex-row sm:items-center sm:justify-between"
                        key={session.id}
                      >
                        <div>
                          <p className="font-medium text-slate-900">
                            {session.userAgent ?? "未知设备"}
                          </p>
                          <p className="text-xs text-slate-500">
                            最近活动：{formatDate(session.lastSeenAt)}
                          </p>
                        </div>
                        <Badge variant={session.revokedAt ? "neutral" : "success"}>
                          {session.revokedAt ? `已撤销：${session.revokeReason ?? ""}` : "活动中"}
                        </Badge>
                      </div>
                    ))}
                    {user.data.user.sessions.length === 0 ? (
                      <p className="p-4 text-sm text-slate-500">没有会话记录。</p>
                    ) : null}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>应用授权</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="divide-y divide-slate-200">
                    {user.data.user.consents.map((consent) => (
                      <div
                        className="flex flex-col gap-1 p-4 text-sm sm:flex-row sm:items-center sm:justify-between"
                        key={consent.id}
                      >
                        <div>
                          <p className="font-medium text-slate-900">{consent.client.name}</p>
                          <p className="text-xs text-slate-500">{consent.scopes.join(" ")}</p>
                        </div>
                        <Badge variant={consent.revokedAt ? "neutral" : "success"}>
                          {consent.revokedAt ? "已撤销" : "有效"}
                        </Badge>
                      </div>
                    ))}
                    {user.data.user.consents.length === 0 ? (
                      <p className="p-4 text-sm text-slate-500">没有授权记录。</p>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            </>
          ) : null}
        </div>
      )}
    </AdminShell>
  );
}
