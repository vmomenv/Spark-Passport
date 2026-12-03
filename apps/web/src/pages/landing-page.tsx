import { Button } from "@/components/ui/button";

const foundationItems = [
  {
    title: "Monorepo 工程",
    description: "pnpm workspace、严格 TypeScript、ESLint、Prettier、Vitest 与 Playwright。",
    state: "已完成",
  },
  {
    title: "数据库基础结构",
    description:
      "PostgreSQL 与 Prisma Schema：用户、外部身份、OAuth Client、会话、审计与 OIDC 存储。",
    state: "已完成",
  },
  {
    title: "OIDC Provider",
    description: "标准 Authorization Code Flow、PKCE、JWKS 与 Token 生命周期。",
    state: "阶段五启用",
  },
  {
    title: "Flarum 账户登录",
    description: "通过 spark-pass-bridge 扩展验证现有 Flarum 账户，不接触密码哈希。",
    state: "阶段三启用",
  },
];

export function LandingPage() {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-6">
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-lg bg-slate-900 text-sm font-bold text-white">
              SP
            </span>
            <div className="leading-tight">
              <p className="text-sm font-semibold text-slate-900">Spark Pass</p>
              <p className="text-xs text-slate-500">星火通行证</p>
            </div>
          </div>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600">
            工程初始化
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-16">
        <div className="max-w-2xl">
          <p className="text-sm font-medium text-slate-500">星火社区统一身份认证中心</p>
          <h1 className="mt-3 text-4xl font-semibold tracking-tight text-slate-900 sm:text-5xl">
            一个账号，通行星火生态
          </h1>
          <p className="mt-5 text-base leading-7 text-slate-600">
            Spark Pass 使用现有 Flarum 账户完成登录，并通过标准 OAuth 2.0 / OpenID Connect
            向星火生态的其他项目提供身份认证。应用不会接触你的论坛密码。
          </p>
        </div>

        <section className="mt-12 grid gap-4 sm:grid-cols-2">
          {foundationItems.map((item) => (
            <article
              key={item.title}
              className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
            >
              <div className="flex items-start justify-between gap-4">
                <h2 className="text-base font-semibold text-slate-900">{item.title}</h2>
                <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                  {item.state}
                </span>
              </div>
              <p className="mt-3 text-sm leading-6 text-slate-600">{item.description}</p>
            </article>
          ))}
        </section>

        <section className="mt-10 rounded-xl border border-dashed border-slate-300 bg-white/60 p-6">
          <h2 className="text-sm font-semibold text-slate-900">当前状态</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            第一阶段只提供工程基础与数据库结构。登录、授权、个人中心和管理后台尚未实现，
            因此页面暂不提供可用的登录入口。
          </p>
          <div className="mt-4">
            <Button variant="outline" size="sm" disabled>
              登录功能将在阶段四开放
            </Button>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-col gap-1 px-6 py-6 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <p>Spark Pass · 星火通行证</p>
          <p>passport.spark-app.store</p>
        </div>
      </footer>
    </div>
  );
}
