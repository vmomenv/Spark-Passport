import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/lib/api";

export function LogoutPage() {
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const [completed, setCompleted] = useState(searchParams.get("completed") === "1");

  const logout = useMutation({
    mutationFn: api.logout,
    onSuccess: () => {
      queryClient.clear();
      setCompleted(true);
    },
  });

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
      <Card className="w-full max-w-sm">
        <CardContent className="space-y-4 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-600">
            SP
          </div>
          <h1 className="text-lg font-semibold text-slate-900">
            {completed ? "已退出登录" : "退出 Spark Pass？"}
          </h1>
          <p className="text-sm leading-6 text-slate-600">
            {completed
              ? "当前设备上的 Spark Pass 会话已结束，同时已清除 OIDC 单点登录状态。"
              : "退出后需要重新使用星火论坛账户登录。不会影响你在星火论坛的其他登录会话。"}
          </p>

          {logout.error ? <Alert>退出失败，请稍后重试。</Alert> : null}

          {completed ? (
            <div className="flex flex-col gap-2">
              <Link
                className="inline-flex h-10 items-center justify-center rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800"
                to="/login"
              >
                重新登录
              </Link>
              <Link
                className="inline-flex h-10 items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-900 hover:bg-slate-100"
                to="/"
              >
                返回首页
              </Link>
            </div>
          ) : (
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Link
                className="inline-flex h-10 flex-1 items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-900 hover:bg-slate-100"
                to="/account"
              >
                取消
              </Link>
              <Button
                className="flex-1"
                disabled={logout.isPending}
                onClick={() => logout.mutate()}
              >
                {logout.isPending ? "正在退出…" : "确认退出"}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
