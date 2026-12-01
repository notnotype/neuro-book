# 官方站部署

一台主机、一个容器，前面是主机上已有的 Nginx（443 上按 SNI 分流）。行为合同见 [`site.operations`](../../../docs/specs/site/operations.md)；容器的属主、停止宽限与环境缺省见 [`nb-site-server/AGENTS.md`](../AGENTS.md) 的部署一节。

| 文件 | 放到主机的哪里 |
|---|---|
| `compose.yml` | `/srv/nb-site/compose.yml` |
| `env.example` | 填好后存为 `/srv/nb-site/.env`（0600） |
| `nginx/nb-site.conf` | `/etc/nginx/conf.d/nb-site.conf` |
| `nginx/stream-map.conf` | 两行加进 stream 层的 SNI 映射 |
| `nginx/redirect.conf` | 只做跳转的域名，按需追加到 `nb-site.conf` |
| `logrotate/nb-site` | `/etc/logrotate.d/nb-site` |
| `cron/nb-site` | `/etc/cron.d/nb-site` |

Nginx、cron 两份里的 `SITE_HOST`、`TELEMETRY_HOST` 换成真实主机名：

```sh
sed -e 's/TELEMETRY_HOST/telemetry.nbook.example.com/g' -e 's/SITE_HOST/nbook.example.com/g' nginx/nb-site.conf > /etc/nginx/conf.d/nb-site.conf
```

## 构建镜像

在构建机上（要求条款正文不是占位，`NB_SITE_RELEASE=1` 时占位正文会让构建失败）：

```sh
TAG=nb-site:$(git rev-parse --short HEAD)
NB_SITE_RELEASE=1 bun run --cwd packages/nb-site-server build:image --tag "$TAG"
bun run --cwd packages/nb-site-server smoke:image --tag "$TAG"
docker save "$TAG" | gzip > nb-site.tar.gz      # 传到主机后：gunzip -c nb-site.tar.gz | docker load
```

CI 的 `site-image` 作业不设 `NB_SITE_RELEASE`，它打出的镜像不拿来部署。

## 第一次部署

```sh
install -d -m 755 /srv/nb-site
install -d -m 700 -o 1000 -g 1000 /srv/nb-site/data
install -d -m 755 /var/log/nginx/nb-site /etc/nginx/nb-site/tls
# 放 compose.yml 与 .env；从旧站导入时先照 site.legacy-import 跑 legacy-precheck、legacy-import，再起服务
cd /srv/nb-site && docker compose up -d && docker compose ps     # 等到 healthy
curl -s http://127.0.0.1:3100/health/ready
```

在容器里跑一次性命令（例如创建管理员、导入）：

```sh
docker compose run --rm --no-deps site create-admin <用户名>
```

### 证书

沿用 acme.sh 的 webroot（`/var/www/neuro-book-site-acme`，Nginx 80 端口的 ACME 块指向它），CA 写明 Let's Encrypt：acme.sh 缺省是 ZeroSSL，要先注册邮箱。签好后装到 Nginx 读的位置，续期时 acme.sh 会照这里记下的位置重新拷贝并 reload：

```sh
~/.acme.sh/acme.sh --issue --server letsencrypt --ecc -d <主机名> -w /var/www/neuro-book-site-acme
~/.acme.sh/acme.sh --install-cert --ecc -d <主机名> \
  --key-file /etc/nginx/nb-site/tls/<主机名>.key --fullchain-file /etc/nginx/nb-site/tls/<主机名>.crt \
  --reloadcmd "systemctl reload nginx"
```

### Nginx

改之前打包 `/etc/nginx`；放好配置后 `nginx -t` 通过再 `systemctl reload nginx`，不通过就恢复。

## 升级与换回

```sh
cd /srv/nb-site
docker compose exec -T site bun --no-env-file /app/server.js backup < /dev/null   # 用正在运行的旧版本备份；exec 会读标准输入，脚本里不重定向会吃掉后面的行
# 载入新镜像，把 .env 里的 NB_SITE_IMAGE 改成新标签
docker compose up -d && docker compose ps
```

换回上一版：`NB_SITE_IMAGE` 改回上一个标签再 `docker compose up -d`。只换程序、不回滚数据库；相邻版本可互换（`site.operations` 输出 7），跨了几个版本时先在备份副本上试。

## 再绑一个域名

站点只有一个正式地址 `NB_SITE_URL`：Cookie、OAuth 的签发者与回调都按它，所以别的域名只做跳转，照 `nginx/redirect.conf` 加一个虚拟主机（文件头写了另外要改的三处）。

换正式地址时改 `NB_SITE_URL` 并重启：已登录的会话失效，Google、GitHub 的回调地址要在它们那边改，接入官方站 OAuth 的外部应用要改签发者。遥测写入口的地址打进了发出去的应用，不随这里改，旧地址要一直留着。
