import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";

import { AdminShell } from "@/components/admin-shell";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <Card>
      <CardContent>
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
        <p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p>
      </CardContent>
    </Card>
  );
}

export function AdminDashboardPage() {
  const status = useQuery({ queryKey: ["admin", "status"], queryFn: api.admin.systemStatus });

  return (
    <AdminShell>
      {() => (
        <div className="space-y-6">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">管理概览</h1>
            <p className="mt-1 text-sm text-slate-600">Spark Pass 运行状态与关键指标。</p>
          </div>

          {status.error ? <Alert>无法读取系统状态。</Alert> : null}

          {status.data ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Stat label="用户" value={status.data.counts.users} />
                <Stat label="活动会话" value={status.data.counts.activeSessions} />
                <Stat label="OAuth 应用" value={status.data.counts.clients} />
                <Stat label="有效授权" value={status.data.counts.activeConsents} />
                <Stat label="失败 Webhook" value={status.data.counts.failedWebhooks} />
                <Stat label="活动签名密钥" value={status.data.counts.activeSigningKeys} />
              </div>

              <Card>
                <CardHeader>
                  <CardTitle>运行状态</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
                  <p>服务：{status.data.status}</p>
                  <p>数据库：{status.data.database ? "正常" : "异常"}</p>
                  <p>Redis：{status.data.redis ? "正常" : "异常"}</p>
                  <p>Issuer：{status.data.issuer}</p>
                  <p>版本：{status.data.version}</p>
                  <p>运行时间：{Math.floor(status.data.uptimeSeconds / 60)} 分钟</p>
                </CardContent>
              </Card>
            </>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { to: "/admin/users", label: "用户管理" },
              { to: "/admin/apps", label: "应用管理" },
              { to: "/admin/consents", label: "用户授权" },
              { to: "/admin/audit-logs", label: "审计日志" },
            ].map((item) => (
              <Link
                className="rounded-xl border border-slate-200 bg-white p-4 text-sm font-medium text-slate-800 shadow-sm hover:border-slate-300"
                key={item.to}
                to={item.to}
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>
      )}
    </AdminShell>
  );
}
