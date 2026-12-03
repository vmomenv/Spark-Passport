import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { AdminShell } from "@/components/admin-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";

const allScopes = ["openid", "profile", "email", "offline_access"];

export function AdminAppsPage() {
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [clientType, setClientType] = useState<"confidential" | "public">("confidential");
  const [scopes, setScopes] = useState<string[]>(["openid", "profile", "email"]);
  const [redirects, setRedirects] = useState("https://example.com/callback");
  const [newSecret, setNewSecret] = useState<string | null>(null);

  const clients = useQuery({ queryKey: ["admin", "clients"], queryFn: () => api.admin.clients() });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin", "clients"] });
  };

  const create = useMutation({
    mutationFn: () =>
      api.admin.createClient({
        name: name.trim(),
        description: description.trim() || undefined,
        clientType,
        allowedScopes: scopes,
        redirectUris: redirects
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean),
      }),
    onSuccess: (result) => {
      setNewSecret(result.client_secret);
      setShowCreate(false);
      setName("");
      setDescription("");
      setRedirects("https://example.com/callback");
      refresh();
    },
  });

  const update = useMutation({
    mutationFn: (input: { id: string; isActive: boolean }) =>
      api.admin.updateClient(input.id, { isActive: input.isActive }),
    onSuccess: refresh,
  });

  const rotate = useMutation({
    mutationFn: api.admin.rotateClientSecret,
    onSuccess: (result) => {
      setNewSecret(result.client_secret);
      refresh();
    },
  });

  const archive = useMutation({
    mutationFn: api.admin.archiveClient,
    onSuccess: refresh,
  });

  return (
    <AdminShell>
      {() => (
        <div className="space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h1 className="text-xl font-semibold text-slate-900">应用管理</h1>
              <p className="mt-1 text-sm text-slate-600">
                管理 OAuth Client、回调地址与客户端密钥。
              </p>
            </div>
            <Button onClick={() => setShowCreate((value) => !value)}>
              {showCreate ? "取消" : "新建应用"}
            </Button>
          </div>

          {newSecret ? (
            <Alert variant="info">
              <p className="font-medium">Client Secret 只显示这一次，请立即保存：</p>
              <code className="mt-2 block break-all rounded bg-white px-3 py-2 text-xs">
                {newSecret}
              </code>
              <button
                className="mt-2 text-xs font-medium underline"
                onClick={() => setNewSecret(null)}
              >
                我已保存
              </button>
            </Alert>
          ) : null}

          {create.error || update.error || rotate.error || archive.error ? (
            <Alert>操作失败，请检查输入或稍后重试。</Alert>
          ) : null}

          {showCreate ? (
            <Card>
              <CardHeader>
                <CardTitle>新建 OAuth Client</CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  className="space-y-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    create.mutate();
                  }}
                >
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="text-sm">
                      <span className="mb-1.5 block font-medium text-slate-700">名称</span>
                      <input
                        className="h-10 w-full rounded-md border border-slate-300 px-3 text-sm"
                        required
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                      />
                    </label>
                    <label className="text-sm">
                      <span className="mb-1.5 block font-medium text-slate-700">类型</span>
                      <select
                        className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
                        value={clientType}
                        onChange={(event) =>
                          setClientType(event.target.value as "confidential" | "public")
                        }
                      >
                        <option value="confidential">Confidential</option>
                        <option value="public">Public</option>
                      </select>
                    </label>
                  </div>

                  <label className="block text-sm">
                    <span className="mb-1.5 block font-medium text-slate-700">描述</span>
                    <input
                      className="h-10 w-full rounded-md border border-slate-300 px-3 text-sm"
                      value={description}
                      onChange={(event) => setDescription(event.target.value)}
                    />
                  </label>

                  <fieldset className="text-sm">
                    <legend className="mb-2 font-medium text-slate-700">Scope</legend>
                    <div className="flex flex-wrap gap-3">
                      {allScopes.map((scope) => (
                        <label className="flex items-center gap-2" key={scope}>
                          <input
                            checked={scopes.includes(scope)}
                            type="checkbox"
                            onChange={(event) => {
                              setScopes((current) =>
                                event.target.checked
                                  ? [...current, scope]
                                  : current.filter((value) => value !== scope),
                              );
                            }}
                          />
                          {scope}
                        </label>
                      ))}
                    </div>
                  </fieldset>

                  <label className="block text-sm">
                    <span className="mb-1.5 block font-medium text-slate-700">
                      回调地址（每行一个）
                    </span>
                    <textarea
                      className="min-h-24 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
                      required
                      value={redirects}
                      onChange={(event) => setRedirects(event.target.value)}
                    />
                  </label>

                  <Button disabled={create.isPending || !scopes.includes("openid")} type="submit">
                    {create.isPending ? "正在创建…" : "创建应用"}
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardContent className="p-0">
              <div className="divide-y divide-slate-200">
                {clients.data?.clients.map((client) => (
                  <div className="space-y-3 p-4 sm:p-5" key={client.id}>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-medium text-slate-900">{client.name}</p>
                          <Badge variant={client.isActive ? "success" : "neutral"}>
                            {client.isActive ? "启用" : "停用"}
                          </Badge>
                          <Badge>{client.clientType}</Badge>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {client.clientId} · {client.allowedScopes.join(" ")}
                        </p>
                        <p className="mt-1 break-all text-xs text-slate-500">
                          {client.redirectUris.join(", ")}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            update.mutate({ id: client.id, isActive: !client.isActive })
                          }
                        >
                          {client.isActive ? "停用" : "启用"}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            if (window.confirm("轮换后旧 Secret 立即失效，确定继续？")) {
                              rotate.mutate(client.id);
                            }
                          }}
                        >
                          轮换 Secret
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            if (window.confirm(`归档应用「${client.name}」？`)) {
                              archive.mutate(client.id);
                            }
                          }}
                        >
                          归档
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
                {clients.data?.clients.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">还没有 OAuth 应用。</p>
                ) : null}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </AdminShell>
  );
}
