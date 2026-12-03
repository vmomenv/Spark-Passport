# 本地 Flarum 1.8 测试环境

用于验证 `spark-pass-bridge`、真实账户登录和完整 OIDC 链路。
**仅限本地开发，所有密码与密钥均为测试值，禁止用于生产。**

本仓库已在以下组合实测通过：

- Flarum 1.8.19（core 1.8.22）
- PHP 8.4 + MariaDB
- `flarum/suspend` 扩展（Flarum 默认安装）
- 扩展 ID：`spark-pass-bridge`

## 1. 安装依赖

```bash
sudo apt-get update
sudo apt-get install -y php8.4-mysql php8.4-mbstring php8.4-gd \
  php8.4-zip php8.4-intl php8.4-curl php8.4-xml mariadb-server unzip

curl -sS https://getcomposer.org/installer -o /tmp/composer-setup.php
php /tmp/composer-setup.php --install-dir=/tmp --filename=composer.phar
```

启动数据库并创建库与用户：

```bash
sudo systemctl start mariadb
sudo mariadb -e "
CREATE DATABASE IF NOT EXISTS flarum CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'flarum'@'localhost' IDENTIFIED BY 'flarum_local_password';
GRANT ALL PRIVILEGES ON flarum.* TO 'flarum'@'localhost';
FLUSH PRIVILEGES;"
```

## 2. 安装 Flarum 与扩展

Composer 2.11 默认阻止 Flarum 1.x 使用的旧版 flysystem 安全公告；
本地测试环境需关闭该阻止策略：

```bash
export COMPOSER_NO_INTERACTION=1
php /tmp/composer.phar create-project flarum/flarum:^1.8 /tmp/flarum-local --prefer-dist
cd /tmp/flarum-local
php /tmp/composer.phar config policy.advisories.block false
php /tmp/composer.phar update --prefer-dist

php /tmp/composer.phar config repositories.spark-pass \
  '{"type":"path","url":"/绝对路径/Spark-Passport/flarum-extension/spark-pass-bridge","options":{"symlink":true}}'
php /tmp/composer.phar require spark-pass/flarum-bridge:@dev
```

把 `install.json` 复制为安装配置，按实际路径与数据库调整后执行：

```bash
cp /绝对路径/Spark-Passport/deploy/local-flarum/install.json /tmp/flarum-install.json
php flarum install --file=/tmp/flarum-install.json
php flarum extension:enable spark-pass-bridge
php flarum cache:clear
```

## 3. 配置 Bridge 密钥

写入 Flarum 根目录 `config.php`（嵌套键）：

```php
'spark-pass' => [
    'bridge_secret' => 'local-bridge-secret-0123456789abcdef',
    'webhook_secret' => 'local-webhook-secret-0123456789abcdef',
    'webhook_url' => 'http://127.0.0.1:3000/internal/webhooks/flarum',
],
```

## 4. 启动服务

```bash
cd /tmp/flarum-local
cp /绝对路径/Spark-Passport/deploy/local-flarum/router.php .
php -S 127.0.0.1:8080 -t public router.php
```

验证：

```bash
curl -s http://127.0.0.1:8080/api | head
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:8080/api/spark-pass/users/1   # 401

cd /绝对路径/Spark-Passport
FLARUM_BRIDGE_URL=http://127.0.0.1:8080 \
FLARUM_BRIDGE_SECRET=local-bridge-secret-0123456789abcdef \
FLARUM_ADMIN_USERNAME=admin \
FLARUM_ADMIN_PASSWORD=admin_local_password \
pnpm test:flarum
```

`test:flarum` 验证：未签名请求 401、签名查询成功、管理员密码认证成功、错误密码 401。

## 5. 完整 OIDC 链路

Spark Pass API 使用本地 Flarum 配置启动：

```dotenv
FLARUM_BRIDGE_URL=http://127.0.0.1:8080
FLARUM_BRIDGE_SECRET=local-bridge-secret-0123456789abcdef
FLARUM_WEBHOOK_SECRET=local-webhook-secret-0123456789abcdef
OIDC_ISSUER=http://localhost:3000
```

创建演示 Client（Secret 只显示一次）：

```bash
DEMO_CLIENT_ID=local-demo DEMO_REDIRECT_URI=http://localhost:9999/cb \
  pnpm --silent oidc:seed-client
```

> Client 在 API 启动时加载；创建或轮换 Secret 后需要重启 API。

运行全链路测试（真实 Flarum 密码登录 → Session → OIDC Code → Token → Refresh 轮换 → UserInfo）：

```bash
DEMO_CLIENT_SECRET=<上一步输出> node deploy/local-flarum/full-stack-smoke.mjs
```

通过时输出：

```text
Login OK: admin <admin@spark-app.test>
OIDC OK: sub=<uuid> refresh=rotated
FULL STACK SMOKE PASSED
```

## 清理

```bash
pkill -f "php -S 127.0.0.1:8080" || true
sudo mariadb -e "DROP DATABASE IF EXISTS flarum;"
rm -rf /tmp/flarum-local
```
