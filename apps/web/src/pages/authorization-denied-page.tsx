import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

function safeRedirect(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) {
      return null;
    }
    // Only provider resume URLs are allowed; prevents open redirects.
    return url.pathname.startsWith("/auth/") ? url.toString() : null;
  } catch {
    return null;
  }
}

export function AuthorizationDeniedPage() {
  const [searchParams] = useSearchParams();
  const target = safeRedirect(searchParams.get("redirect"));
  const [seconds, setSeconds] = useState(3);

  useEffect(() => {
    if (!target) return;
    const timer = window.setInterval(() => {
      setSeconds((current) => {
        if (current <= 1) {
          window.clearInterval(timer);
          window.location.assign(target);
          return 0;
        }
        return current - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [target]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
      <Card className="w-full max-w-md">
        <CardContent className="space-y-4 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-slate-100 text-xl">
            ×
          </div>
          <h1 className="text-lg font-semibold text-slate-900">已拒绝授权</h1>
          <p className="text-sm leading-6 text-slate-600">
            应用不会获得你的身份信息。你仍然可以随时重新发起登录并授权。
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
            {target ? (
              <Button onClick={() => window.location.assign(target)}>
                返回应用{seconds > 0 ? `（${seconds}）` : ""}
              </Button>
            ) : null}
            <Link
              className="inline-flex h-10 items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-900 hover:bg-slate-100"
              to="/account"
            >
              返回账户中心
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
