import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { ApiError, api, type ApiSession } from "@/lib/api";

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function deviceLabel(userAgent: string | null): string {
  if (!userAgent) {
    return "未知设备";
  }

  if (/mobile|android|iphone/i.test(userAgent)) {
    return "移动设备";
  }

  if (/edg\//i.test(userAgent)) {
    return "Microsoft Edge";
  }

  if (/chrome\//i.test(userAgent)) {
    return "Chrome 浏览器";
  }

  if (/firefox\//i.test(userAgent)) {
    return "Firefox 浏览器";
  }

  if (/safari\//i.test(userAgent)) {
    return "Safari 浏览器";
  }

  return "桌面设备";
}

export function AccountPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const me = useQuery({
    queryKey: ["me"],
    queryFn: api.me,
    retry: false,
  });
  const sessions = useQuery({
    queryKey: ["sessions"],
    queryFn: api.sessions,
    enabled: me.isSuccess,
    retry: false,
  });

  useEffect(() => {
    if (me.error instanceof ApiError && me.error.status === 401) {
      navigate("/login", { replace: true });
    }
  }, [me.error, navigate]);

  const logout = useMutation({
    mutationFn: api.logout,
    onSettled: () => {
      queryClient.clear();
      navigate("/login", { replace: true });
    },
  });

  const revokeSession = useMutation({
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

  if (me.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        正在加载账户信息…
      </div>
    );
  }

  if (!me.data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <Link className="text-sm font-medium text-slate-700 underline" to="/login">
          前往登录
        </Link>
      </div>
    );
  }

  const user = me.data.user;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-6">
          <Link className="flex items-center gap-3" to="/">
            <span className="flex size-9 items-center justify-center rounded-lg bg-slate-900 text-sm font-bold text-white">
              SP
            </span>
            <span className="text-sm font-semibold text-slate-900">Spark Pass</span>
          </Link>
          <Button size="sm" variant="ghost" onClick={() => logout.mutate()}>
            退出登录
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-6 py-10">
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">账户</p>
              <h1 className="mt-1 text-2xl font-semibold text-slate-900">{user.username}</h1>
              <p className="mt-1 text-sm text-slate-600">{user.email}</p>
            </div>
            <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
              已登录
            </span>
          </div>
          <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-slate-500">邮箱状态</dt>
              <dd className="mt-1 font-medium text-slate-900">
                {user.emailVerified ? "已验证" : "未验证"}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">身份来源</dt>
              <dd className="mt-1 font-medium text-slate-900">Flarum</dd>
            </div>
            <div>
              <dt className="text-slate-500">加入时间</dt>
              <dd className="mt-1 font-medium text-slate-900">{formatDate(user.createdAt)}</dd>
            </div>
          </dl>
          <p className="mt-6 text-xs leading-5 text-slate-500">
            用户名、邮箱与头像以星火论坛为准。修改资料请前往星火论坛。
          </p>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-6 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">登录设备</h2>
              <p className="mt-1 text-sm text-slate-600">撤销不再使用的设备，保护账户安全。</p>
            </div>
            <Button
              disabled={revokeAll.isPending}
              size="sm"
              variant="outline"
              onClick={() => revokeAll.mutate()}
            >
              撤销全部会话
            </Button>
          </div>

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
                    {session.current ? (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                        当前设备
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    最近活动：{formatDate(session.lastSeenAt)}
                  </p>
                </div>
                <Button
                  disabled={revokeSession.isPending}
                  size="sm"
                  variant="ghost"
                  onClick={() => revokeSession.mutate(session.id)}
                >
                  撤销
                </Button>
              </li>
            ))}
          </ul>

          {sessions.isLoading ? <p className="p-6 text-sm text-slate-500">正在加载设备…</p> : null}
          {sessions.data?.sessions.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">没有其他活动会话。</p>
          ) : null}
        </section>

        {revokeSession.error || revokeAll.error || logout.error ? (
          <p className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
            操作失败，请刷新页面后重试。
          </p>
        ) : null}
      </main>
    </div>
  );
}
