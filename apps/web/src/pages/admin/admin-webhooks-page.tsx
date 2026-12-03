import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { AdminShell } from "@/components/admin-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/lib/api";

export function AdminWebhooksPage() {
  const [status, setStatus] = useState("");
  const query = status ? `status=${status}` : "";
  const events = useQuery({
    queryKey: ["admin", "webhooks", status],
    queryFn: () => api.admin.webhookEvents(query),
  });

  return (
    <AdminShell>
      {() => (
        <div className="space-y-5">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Webhook 日志</h1>
            <p className="mt-1 text-sm text-slate-600">Flarum 事件接收、幂等与失败记录。</p>
          </div>

          <select
            className="h-10 rounded-md border border-slate-300 bg-white px-3 text-sm outline-none focus:border-slate-500"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="">全部状态</option>
            <option value="processed">processed</option>
            <option value="failed">failed</option>
            <option value="received">received</option>
            <option value="ignored">ignored</option>
          </select>

          {events.error ? <Alert>加载 Webhook 日志失败。</Alert> : null}

          <Card>
            <CardContent className="p-0">
              <div className="divide-y divide-slate-200">
                {events.data?.events.map((event) => (
                  <div className="p-4 sm:p-5" key={event.id}>
                    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-sm font-medium text-slate-900">
                        {event.eventType}{" "}
                        <span className="text-xs font-normal text-slate-500">
                          #{event.externalEventId}
                        </span>
                      </p>
                      <Badge
                        variant={
                          event.status === "processed"
                            ? "success"
                            : event.status === "failed"
                              ? "warning"
                              : "neutral"
                        }
                      >
                        {event.status}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      接收：{new Date(event.receivedAt).toLocaleString("zh-CN")} · 尝试{" "}
                      {event.attempts} 次
                    </p>
                    {event.error ? (
                      <p className="mt-1 text-xs text-red-600">{event.error}</p>
                    ) : null}
                  </div>
                ))}
                {events.data?.events.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">没有 Webhook 记录。</p>
                ) : null}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </AdminShell>
  );
}
