import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { AccountShell } from "@/components/account-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";

const scopeLabels: Record<string, string> = {
  openid: "确认你的身份",
  profile: "用户名、昵称与头像",
  email: "邮箱与验证状态",
  offline_access: "在你离线时保持授权",
};

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function ApplicationsPage() {
  const queryClient = useQueryClient();
  const applications = useQuery({
    queryKey: ["applications"],
    queryFn: api.applications,
  });
  const revoke = useMutation({
    mutationFn: api.revokeApplication,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["applications"] });
    },
  });

  return (
    <AccountShell active="applications">
      {() => (
        <div className="space-y-6">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">授权应用</h1>
            <p className="mt-1 text-sm text-slate-600">
              这些应用已获得你的授权。撤销后，应用现有的访问令牌会立即失效。
            </p>
          </div>

          {revoke.error ? <Alert>撤销失败，请刷新页面后重试。</Alert> : null}

          {applications.isLoading ? (
            <Card>
              <CardContent className="text-sm text-slate-500">正在加载授权应用…</CardContent>
            </Card>
          ) : null}

          {applications.data?.applications.length === 0 ? (
            <Card>
              <CardContent className="text-sm text-slate-600">
                你还没有授权任何应用。通过 Spark Pass 登录应用后会显示在这里。
              </CardContent>
            </Card>
          ) : null}

          <div className="space-y-4">
            {applications.data?.applications.map((application) => (
              <Card key={application.id}>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <CardTitle>{application.name}</CardTitle>
                    <p className="mt-1 text-sm text-slate-600">
                      {application.description ?? `Client ID: ${application.clientId}`}
                    </p>
                  </div>
                  <Badge variant={application.clientActive ? "neutral" : "warning"}>
                    {application.clientActive ? "已授权" : "应用已停用"}
                  </Badge>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                      授权范围
                    </p>
                    <ul className="mt-2 grid gap-1.5 text-sm text-slate-700 sm:grid-cols-2">
                      {application.scopes.map((scope) => (
                        <li key={scope}>· {scopeLabels[scope] ?? scope}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-slate-500">
                      授权时间：{formatDate(application.grantedAt)}
                    </p>
                    <Button
                      disabled={revoke.isPending}
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        if (window.confirm(`确定撤销对「${application.name}」的授权吗？`)) {
                          revoke.mutate(application.id);
                        }
                      }}
                    >
                      撤销授权
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}
    </AccountShell>
  );
}
