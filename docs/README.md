# Spark Pass 文档索引

| 文档                                                            | 适合谁        | 内容                         |
| --------------------------------------------------------------- | ------------- | ---------------------------- |
| [README](../README.md)                                          | 所有人        | 项目概览、快速启动           |
| [架构说明](architecture.md)                                     | 开发者        | 组件、认证、OIDC、数据流     |
| [OIDC 接入指南](oidc-integration.md)                            | 接入方 / AI   | Web、SPA、移动端如何接入 SSO |
| [AI 接入 Skill](../skills/spark-pass-oidc-integration/SKILL.md) | AI Agent      | 可直接读取的执行规范         |
| [API 参考](api.md)                                              | 前后端 / 运维 | 业务、管理、Webhook API      |
| [OpenAPI 3.1](openapi.yaml)                                     | 工具链        | 机器可读接口定义             |
| [开发文档](development.md)                                      | 开发者        | 环境、命令、测试、调试       |
| [安全说明](security.md)                                         | 安全 / 运维   | 威胁模型、密钥、限流、审计   |
| [部署文档](deployment.md)                                       | 运维          | Docker、HTTPS、备份恢复      |
| [上线检查清单](go-live-checklist.md)                            | 运维 / 负责人 | 上线前逐项确认               |
| [开发路线](development-roadmap.md)                              | 项目成员      | 阶段与完成状态               |
| [Flarum Bridge 调研](flarum-bridge-research.md)                 | 扩展开发者    | Flarum 1.8 实际 API 依据     |

## 快速导航

- 第一次接入应用：从 [OIDC 接入指南](oidc-integration.md) 开始。
- 使用现成 Demo：`demo/web-app`、`demo/spa`。
- 部署生产：按 [部署文档](deployment.md) 与 [上线检查清单](go-live-checklist.md) 执行。
- 管理后台：`/admin`，需要 MySQL/PostgreSQL 中的 `users.is_admin`。
- API 调试：从 `/api/auth/csrf` 开始，所有写操作需要 `X-CSRF-Token`。
