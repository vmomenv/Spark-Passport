import { Link } from "react-router-dom";

export function NotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 px-6 text-center">
      <p className="text-sm font-medium text-slate-500">404</p>
      <h1 className="text-2xl font-semibold text-slate-900">页面不存在</h1>
      <Link className="text-sm font-medium text-slate-700 underline underline-offset-4" to="/">
        返回首页
      </Link>
    </div>
  );
}
