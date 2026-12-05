import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/user-avatar";
import { ApiError, api, type ApiUser } from "@/lib/api";

const navigation = [
  { to: "/account", label: "账户总览", end: true },
  { to: "/account/applications", label: "授权应用", end: false },
  { to: "/account/sessions", label: "登录设备", end: false },
];

export function AccountShell({
  children,
  active,
}: {
  children: (user: ApiUser) => ReactNode;
  active: "overview" | "applications" | "sessions";
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me, retry: false });

  useEffect(() => {
    if (me.error instanceof ApiError && me.error.status === 401) {
      navigate("/login?returnTo=/account", { replace: true });
    }
  }, [me.error, navigate]);

  const logout = useMutation({
    mutationFn: api.logout,
    onSettled: () => {
      queryClient.clear();
      navigate("/logout?completed=1", { replace: true });
    },
  });

  if (me.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        正在加载账户信息…
      </div>
    );
  }

  if (!me.data) {
    return null;
  }

  const user = me.data.user;
  const activePath = active === "overview" ? "/account" : `/account/${active}`;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-6">
          <Link className="flex items-center gap-3" to="/">
            <span className="flex size-9 items-center justify-center rounded-lg bg-slate-900 text-sm font-bold text-white">
              SP
            </span>
            <span className="text-sm font-semibold text-slate-900">Spark Pass</span>
          </Link>
          <div className="flex items-center gap-3">
            <UserAvatar name={user.username} size="sm" src={user.avatarUrl} />
            <span className="hidden text-sm text-slate-600 sm:block">{user.username}</span>
            <Button
              disabled={logout.isPending}
              size="sm"
              variant="outline"
              onClick={() => logout.mutate()}
            >
              退出登录
            </Button>
          </div>
        </div>
      </header>

      <div className="border-b border-slate-200 bg-white">
        <nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-4 sm:px-6">
          {navigation.map((item) => (
            <NavLink
              className={({ isActive }) =>
                [
                  "whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium transition-colors",
                  isActive
                    ? "border-slate-900 text-slate-900"
                    : "border-transparent text-slate-500 hover:text-slate-900",
                ].join(" ")
              }
              end={item.end}
              key={item.to}
              to={item.to}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </div>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
        {activePath ? children(user) : null}
      </main>
    </div>
  );
}
