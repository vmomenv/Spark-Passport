import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { AdminShell } from "@/components/admin-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/lib/api";

export function AdminKeysPage() {
  const queryClient = useQueryClient();
  const keys = useQuery({ queryKey: ["admin", "keys"], queryFn: api.admin.signingKeys });
  const rotate = useMutation({
    mutationFn: api.admin.rotateSigningKey,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "keys"] });
    },
  });
  const retire = useMutation({
    mutationFn: api.admin.retireSigningKey,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "keys"] });
    },
  });

  return (
    <AdminShell>
      {() => (
        <div className="space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h1 className="text-xl font-semibold text-slate-900">签名密钥</h1>
              <p className="mt-1 text-sm text-slate-600">
                管理 RS256 密钥。轮换后新密钥用于签名，旧密钥继续发布以便验证旧 Token。
              </p>
            </div>
            <Button
              disabled={rotate.isPending}
              onClick={() => {
                if (window.confirm("生成新的签名密钥？")) rotate.mutate();
              }}
            >
              轮换密钥
            </Button>
          </div>

          {keys.error || rotate.error || retire.error ? (
            <Alert>操作失败，请稍后重试。</Alert>
          ) : null}

          <Card>
            <CardContent className="p-0">
              <div className="divide-y divide-slate-200">
                {keys.data?.keys.map((key) => (
                  <div
                    className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
                    key={key.id}
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-900">{key.kid}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {key.algorithm} · 创建于 {new Date(key.createdAt).toLocaleString("zh-CN")}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <Badge variant={key.isActive ? "success" : "neutral"}>
                        {key.isActive ? "活动中" : "已退役"}
                      </Badge>
                      {key.isActive ? (
                        <Button
                          disabled={retire.isPending}
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            if (window.confirm("退役该密钥？旧 Token 将无法再通过 JWKS 验证。")) {
                              retire.mutate(key.id);
                            }
                          }}
                        >
                          退役
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </AdminShell>
  );
}
