import { useQuery } from "@tanstack/react-query";

import { AdminShell } from "@/components/admin-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/lib/api";

export function AdminStatusPage() {
  const status = useQuery({ queryKey: ["admin", "status"], queryFn: api.admin.systemStatus });

  return (
    <AdminShell>
      {() => (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-xl font-semibold text-slate-900">系统状态</h1>
              <p className="mt-1 text-sm text-slate-600">数据库、Redis、Issuer 与关键计数。</p>
            </div>
            <Button size="sm" variant="outline" onClick={() => void status.refetch()}>
              刷新
            </Button>
          </div>

          {status.error ? <Alert>无法读取系统状态。</Alert> : null}

          {status.data ? (
            <>
              <Card>
                <CardContent className="flex flex-wrap items-center gap-4">
                  <Badge variant={status.data.status === "ok" ? "success" : "warning"}>
                    {status.data.status}
                  </Badge>
                  <span className="text-sm">数据库：{status.data.database ? "正常" : "异常"}</span>
                  <span className="text-sm">Redis：{status.data.redis ? "正常" : "异常"}</span>
                  <span className="text-sm">Issuer：{status.data.issuer}</span>
                  <span className="text-sm">版本：{status.data.version}</span>
                  <span className="text-sm">Node：{status.data.node}</span>
                  <span className="text-sm">
                    运行：{Math.floor(status.data.uptimeSeconds / 60)} 分钟
                  </span>
                </CardContent>
              </Card>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {Object.entries(status.data.counts).map(([key, value]) => (
                  <Card key={key}>
                    <CardContent>
                      <p className="text-xs uppercase tracking-wide text-slate-500">{key}</p>
                      <p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p>
                    </CardContent>
                  </Card>
                ))}
              </div>

              {status.data.lastWebhook ? (
                <Card>
                  <CardContent className="text-sm text-slate-600">
                    最近 Webhook：{status.data.lastWebhook.eventType} ·{" "}
                    {status.data.lastWebhook.status} ·{" "}
                    {new Date(status.data.lastWebhook.receivedAt).toLocaleString("zh-CN")}
                  </CardContent>
                </Card>
              ) : null}
            </>
          ) : null}
        </div>
      )}
    </AdminShell>
  );
}
