import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { api, loginErrorMessage } from "@/lib/api";

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [identification, setIdentification] = useState("");
  const [password, setPassword] = useState("");
  const [csrfToken, setCsrfToken] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;

    api
      .getCsrf()
      .then((result) => {
        if (active) {
          setCsrfToken(result.csrfToken);
        }
      })
      .catch(() => {
        if (active) {
          setError("无法连接服务器，请稍后刷新页面。");
        }
      });

    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!csrfToken) {
      setError("页面尚未准备好，请刷新后重试。");
      return;
    }

    setSubmitting(true);
    setError("");

    try {
      await api.login({ identification: identification.trim(), password });
      const returnTo = searchParams.get("returnTo");
      const target =
        returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/account";
      navigate(target, { replace: true });
    } catch (loginError) {
      setError(loginErrorMessage(loginError));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-6">
          <Link className="flex items-center gap-3" to="/">
            <span className="flex size-9 items-center justify-center rounded-lg bg-slate-900 text-sm font-bold text-white">
              SP
            </span>
            <span className="text-sm font-semibold text-slate-900">Spark Pass</span>
          </Link>
          <Link className="text-sm text-slate-600 hover:text-slate-900" to="/">
            返回首页
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 text-center">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">登录星火通行证</h1>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              使用你的星火论坛账户登录，无需单独注册。
            </p>
          </div>

          <form
            className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
            onSubmit={handleSubmit}
          >
            <div className="space-y-4">
              <div>
                <label
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                  htmlFor="identification"
                >
                  用户名或邮箱
                </label>
                <input
                  autoComplete="username"
                  className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
                  id="identification"
                  required
                  value={identification}
                  onChange={(event) => setIdentification(event.target.value)}
                />
              </div>

              <div>
                <label
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                  htmlFor="password"
                >
                  密码
                </label>
                <input
                  autoComplete="current-password"
                  className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
                  id="password"
                  required
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </div>
            </div>

            {error ? (
              <p className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
                {error}
              </p>
            ) : null}

            <Button className="mt-6 w-full" disabled={submitting || !csrfToken} type="submit">
              {submitting ? "正在登录…" : "登录"}
            </Button>

            <p className="mt-4 text-center text-xs leading-5 text-slate-500">
              密码由星火论坛验证，Spark Pass 不会保存你的密码。
            </p>
          </form>
        </div>
      </main>
    </div>
  );
}
