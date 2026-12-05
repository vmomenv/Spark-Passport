import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { UserAvatar } from "@/components/user-avatar";
import { ApiError, api } from "@/lib/api";

const scopeLabels: Record<string, string> = {
  openid: "确认你的身份",
  profile: "读取用户名、昵称与头像",
  email: "读取邮箱与验证状态",
  offline_access: "在你离线时保持授权",
};

export function AuthorizePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const uid = searchParams.get("uid") ?? "";
  const returnTo = `/authorize?uid=${encodeURIComponent(uid)}`;

  const details = useQuery({
    queryKey: ["interaction", uid],
    queryFn: () => api.interaction(uid),
    enabled: uid.length > 0,
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const me = useQuery({
    queryKey: ["me"],
    queryFn: api.me,
    enabled: Boolean(details.data?.accountId),
    retry: false,
  });

  useEffect(() => {
    if (details.data && details.data.accountId === null && !details.isFetching) {
      navigate(`/login?returnTo=${encodeURIComponent(returnTo)}`, { replace: true });
    }
  }, [details.data, details.isFetching, navigate, returnTo]);

  const approve = useMutation({
    mutationFn: () => api.completeInteraction(uid),
    onSuccess: (result) => {
      window.location.assign(result.redirectTo);
    },
  });

  const deny = useMutation({
    mutationFn: () => api.denyInteraction(uid),
    onSuccess: (result) => {
      navigate(`/authorize/denied?redirect=${encodeURIComponent(result.redirectTo)}`, {
        replace: true,
      });
    },
  });

  if (!uid) {
    return (
      <AuthorizeError title="授权请求无效" message="缺少授权请求标识，请重新从应用发起登录。" />
    );
  }

  if (details.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        正在加载授权请求…
      </div>
    );
  }

  if (details.error) {
    const expired = details.error instanceof ApiError && details.error.status === 404;
    return (
      <AuthorizeError
        title={expired ? "授权请求已过期" : "无法加载授权请求"}
        message={expired ? "请返回应用重新发起登录。" : "请稍后重试，或返回应用重新发起登录。"}
      />
    );
  }

  if (!details.data?.client) {
    return <AuthorizeError title="应用不可用" message="该应用未在 Spark Pass 登记或已被停用。" />;
  }

  const client = details.data.client;
  const scopes = details.data.scopes.length > 0 ? details.data.scopes : ["openid"];

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-6">
          <Link className="flex items-center gap-3" to="/">
            <span className="flex size-9 items-center justify-center rounded-lg bg-slate-900 text-sm font-bold text-white">
              SP
            </span>
            <span className="text-sm font-semibold text-slate-900">Spark Pass</span>
          </Link>
          <span className="text-xs text-slate-500">安全授权</span>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6">
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <div className="mx-auto flex size-14 items-center justify-center rounded-xl bg-slate-900 text-xl font-semibold text-white">
              {client.name.slice(0, 1).toUpperCase()}
            </div>
            <h1 className="mt-4 text-xl font-semibold text-slate-900">授权「{client.name}」</h1>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              {client.description ?? "该应用希望通过 Spark Pass 使用你的星火社区身份。"}
            </p>
          </CardHeader>

          <CardContent className="space-y-5">
            {me.data ? (
              <div className="flex items-center gap-3 rounded-lg bg-slate-50 px-4 py-3 text-sm">
                <UserAvatar name={me.data.user.username} size="md" src={me.data.user.avatarUrl} />
                <div>
                  <p className="text-slate-500">当前账户</p>
                  <p className="mt-0.5 font-medium text-slate-900">
                    {me.data.user.username} · {me.data.user.email}
                  </p>
                </div>
              </div>
            ) : null}

            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                请求的权限
              </p>
              <ul className="mt-2 space-y-2 text-sm text-slate-700">
                {scopes.map((scope) => (
                  <li className="flex gap-2" key={scope}>
                    <span aria-hidden className="text-slate-400">
                      ✓
                    </span>
                    {scopeLabels[scope] ?? scope}
                  </li>
                ))}
              </ul>
            </div>

            {approve.error || deny.error ? <Alert>授权操作失败，请刷新页面后重试。</Alert> : null}
          </CardContent>

          <CardFooter className="flex flex-col-reverse gap-3 sm:flex-row">
            <Button
              className="w-full sm:flex-1"
              disabled={deny.isPending || approve.isPending}
              variant="outline"
              onClick={() => deny.mutate()}
            >
              拒绝
            </Button>
            <Button
              className="w-full sm:flex-1"
              disabled={deny.isPending || approve.isPending}
              onClick={() => approve.mutate()}
            >
              {approve.isPending ? "正在授权…" : "同意授权"}
            </Button>
          </CardFooter>
        </Card>
      </main>

      <footer className="px-6 py-6 text-center text-xs text-slate-500">
        授权后，你可以随时在账户中心撤销此应用的访问权限。
      </footer>
    </div>
  );
}

function AuthorizeError({ title, message }: { title: string; message: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
      <Card className="w-full max-w-md">
        <CardContent className="space-y-3 text-center">
          <h1 className="text-lg font-semibold text-slate-900">{title}</h1>
          <p className="text-sm leading-6 text-slate-600">{message}</p>
          <Link className="inline-block text-sm font-medium text-slate-800 underline" to="/account">
            返回账户中心
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
