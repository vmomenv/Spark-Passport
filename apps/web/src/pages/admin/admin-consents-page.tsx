import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { AdminShell } from "@/components/admin-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/lib/api";

export function AdminConsentsPage() {
  const queryClient = useQueryClient();
  const consents = useQuery({
    queryKey: ["admin", "consents"],
    queryFn: () => api.admin.consents("pageSize=100"),
  });
  const revoke = useMutation({
    mutationFn: api.admin.revokeConsent,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "consents"] });
    },
  });

  return (
    <AdminShell>
      {() => (
        <div className="space-y-5">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">用户授权</h1>
            <p className="mt-1 text-sm text-slate-600">查看并撤销用户对 OAuth 应用的授权。</p>
          </div>

          {consents.error ? <Alert>加载授权记录失败。</Alert> : null}
          {revoke.error ? <Alert>撤销失败，请稍后重试。</Alert> : null}

          <Card>
            <CardContent className="p-0">
              <div className="divide-y divide-slate-200">
                {consents.data?.consents.map((consent) => (
                  <div
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
                    key={consent.id}
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-900">
                        {consent.user.username} → {consent.client.name}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {consent.scopes.join(" ")} ·{" "}
                        {new Date(consent.grantedAt).toLocaleString("zh-CN")}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <Badge variant={consent.revokedAt ? "neutral" : "success"}>
                        {consent.revokedAt ? "已撤销" : "有效"}
                      </Badge>
                      {!consent.revokedAt ? (
                        <Button
                          disabled={revoke.isPending}
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            if (
                              window.confirm(
                                `撤销 ${consent.user.username} 对 ${consent.client.name} 的授权？`,
                              )
                            ) {
                              revoke.mutate(consent.id);
                            }
                          }}
                        >
                          撤销
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
                {consents.data?.consents.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">没有授权记录。</p>
                ) : null}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </AdminShell>
  );
}
