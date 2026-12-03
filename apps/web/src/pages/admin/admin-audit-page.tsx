import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { AdminShell } from "@/components/admin-shell";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/lib/api";

export function AdminAuditPage({ loginOnly = false }: { loginOnly?: boolean }) {
  const [action, setAction] = useState("");
  const [query, setQuery] = useState("");
  const logs = useQuery({
    queryKey: ["admin", loginOnly ? "login-logs" : "audit-logs", query],
    queryFn: () => (loginOnly ? api.admin.loginLogs(query) : api.admin.auditLogs(query)),
  });

  return (
    <AdminShell>
      {() => (
        <div className="space-y-5">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">
              {loginOnly ? "登录日志" : "审计日志"}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {loginOnly
                ? "登录成功、失败、限流与封禁拦截记录。"
                : "管理员操作、安全事件与系统审计记录。"}
            </p>
          </div>

          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setQuery(action.trim() ? `action=${encodeURIComponent(action.trim())}` : "");
            }}
          >
            <input
              className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm outline-none focus:border-slate-500 sm:max-w-sm"
              placeholder="按 action 过滤，例如 auth.login"
              value={action}
              onChange={(event) => setAction(event.target.value)}
            />
            <button
              className="h-10 rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800"
              type="submit"
            >
              筛选
            </button>
          </form>

          {logs.error ? <Alert>加载日志失败。</Alert> : null}

          <Card>
            <CardContent className="p-0">
              <div className="divide-y divide-slate-200">
                {logs.data?.logs.map((log) => (
                  <div className="p-4 sm:p-5" key={log.id}>
                    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-sm font-medium text-slate-900">{log.action}</p>
                      <p className="text-xs text-slate-500">
                        {new Date(log.createdAt).toLocaleString("zh-CN")}
                      </p>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      操作者：{log.actor?.username ?? "系统 / 未登录"}
                      {log.targetType ? ` · 对象：${log.targetType} ${log.targetId ?? ""}` : ""}
                    </p>
                    {log.metadata ? (
                      <pre className="mt-2 overflow-x-auto rounded bg-slate-50 p-2 text-xs text-slate-600">
                        {JSON.stringify(log.metadata)}
                      </pre>
                    ) : null}
                  </div>
                ))}
                {logs.data?.logs.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">没有日志。</p>
                ) : null}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </AdminShell>
  );
}
