import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";

import { AdminShell } from "@/components/admin-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { UserAvatar } from "@/components/user-avatar";
import { api } from "@/lib/api";

export function AdminUsersPage() {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const users = useQuery({
    queryKey: ["admin", "users", query],
    queryFn: () => api.admin.users(query),
  });

  return (
    <AdminShell>
      {() => (
        <div className="space-y-5">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">用户管理</h1>
            <p className="mt-1 text-sm text-slate-600">查看 Spark Pass 用户、身份映射与会话。</p>
          </div>

          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setQuery(search.trim() ? `query=${encodeURIComponent(search.trim())}` : "");
            }}
          >
            <input
              className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm outline-none focus:border-slate-500 sm:max-w-sm"
              placeholder="搜索用户名、邮箱或昵称"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <button
              className="h-10 rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800"
              type="submit"
            >
              搜索
            </button>
          </form>

          {users.error ? <Alert>加载用户失败。</Alert> : null}

          <Card>
            <CardContent className="p-0">
              {users.isLoading ? (
                <p className="p-6 text-sm text-slate-500">正在加载用户…</p>
              ) : (
                <div className="divide-y divide-slate-200">
                  {users.data?.users.map((user) => (
                    <Link
                      className="flex flex-col gap-2 p-4 transition-colors hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between sm:p-5"
                      key={user.id}
                      to={`/admin/users/${user.id}`}
                    >
                      <div className="flex items-center gap-3">
                        <UserAvatar name={user.username} size="md" src={user.avatarUrl} />
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-medium text-slate-900">{user.username}</p>
                            {user.isAdmin ? <Badge variant="warning">管理员</Badge> : null}
                            <Badge variant={user.status === "active" ? "success" : "neutral"}>
                              {user.status}
                            </Badge>
                          </div>
                          <p className="mt-1 text-xs text-slate-500">{user.email}</p>
                        </div>
                      </div>
                      <div className="text-xs text-slate-500 sm:text-right">
                        <p>
                          {user._count.sessions} 个会话 · {user._count.consents} 个授权
                        </p>
                        <p className="mt-1">
                          Flarum ID: {user.externalIdentities[0]?.externalId ?? "未映射"}
                        </p>
                      </div>
                    </Link>
                  ))}
                  {users.data?.users.length === 0 ? (
                    <p className="p-6 text-sm text-slate-500">没有匹配的用户。</p>
                  ) : null}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </AdminShell>
  );
}
