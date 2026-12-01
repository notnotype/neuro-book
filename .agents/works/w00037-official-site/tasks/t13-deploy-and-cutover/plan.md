# t13 部署与切换：实施计划

## 1. Context

t05 到 t12 都已合入 master，新站可以上线。开发者 2026-12-01 定：一步上线（停旧站、导入、起新站、切域名，不再先单独上线遥测写入口）；旧站直接下线，不准备退回旧站；按部署而变的值由 Compose 的环境变量填；“怎么简单怎么来，不要过度防御”。域名（开发者 2026-12-01）：先用 notnotype.com 下的 `nbook.notnotype.com` 与 `telemetry.nbook.notnotype.com`，以后可以再绑别的域名。

依据：[`site.operations`](../../../../../docs/specs/site/operations.md)、[`site.telemetry-ingest`](../../../../../docs/specs/site/telemetry-ingest.md) 的部署前置、[`site.legacy-import`](../../../../../docs/specs/site/legacy-import.md)、[t12 计划第 7 节](../t12-legacy-import/plan.md)、隐私政策里写死的部署前置（见 Task README）。

主机现状（2026-12-01 只读查看）：就是旧站所在的那台 DMIT 机器（Ubuntu 24.04，1 核、2 GB，根分区剩 3.9 GB），Docker 29.6、Compose 5.3。Task README 里“上面没有现成的 Nginx”不对：主机上的 Nginx 在 443 上按 SNI 分流（`stream.d/task128-preflight.conf`），`nbook.notnotype.com` 转到本机 31444 的 HTTPS 虚拟主机，再反代到旧站容器 `127.0.0.1:3100`；同一个 443 还分给 xray 与 llmlint。证书由 acme.sh 签（webroot `/var/www/neuro-book-site-acme`），装在 `/etc/v2ray-agent/tls/`；续期靠 v2ray-agent 的定时任务，它已经不工作了（llmlint 的证书 2026-11-12 已过期，nbook 的到 2027-02-21）。`telemetry.nbook.notnotype.com` 还没有 DNS 记录。

## 2. 技术选型

- 反向代理：沿用主机上的 Nginx，只加 SNI 映射一行与两个虚拟主机。不另装 Caddy：443 已被 Nginx 的 SNI 分流占着，另装要么改分流、要么抢端口，都比加几行配置复杂。
- 证书：沿用 acme.sh 的 webroot 方式；续期用一条只续这两个域名的 cron（`acme.sh --renew`，不到期时什么都不做），不碰 v2ray-agent 与别的域名。
- 镜像分发：本机 `NB_SITE_RELEASE=1` 构建，`docker save | gzip` 经 pc-notype 传到主机 `docker load`，按提交号打标签。不推 GHCR：推送是远端写入，换来的只是少一次传输。
- 容器日志按天轮转：logrotate 的 `copytruncate`（json-file 驱动只有按大小轮转，保证不了“至多 7 天”）。

## 3. 关键设计

### `packages/nb-site-server/deploy/`（新目录，入库）

- `compose.yml`：服务 `site`，`image: ${NB_SITE_IMAGE}`，`env_file: .env`；端口 `127.0.0.1:3100:8080`；数据目录 `./data:/data`（属主 uid 1000）；`read_only`、`tmpfs /tmp`、`cap_drop: ALL`、`no-new-privileges`、`mem_limit: 768m`、`stop_grace_period: 19s`、`restart: unless-stopped`；健康检查用镜像里的 bun 请求 `/health/ready`；json-file 日志 `max-size 10m`、`max-file 3`；桥接网络固定子网 `172.31.0.0/24`（旧站用 172.30，切换时它的网络可能还在）。
- `env.example`：`NB_SITE_IMAGE`、`NB_SITE_URL`、`NB_SITE_TELEMETRY_URL`、`NB_SITE_SESSION_SECRET`（主机上 `openssl rand -base64 48` 生成）、`NB_SITE_IDENTITY_TERMS_VERSION=2026-12-01`、`NB_SITE_TRUSTED_PROXIES=172.31.0.1`（经 docker-proxy 进来的对端是网关）。社交登录的四个变量注释掉，OAuth 应用建好后填上重启。
- `nginx/`：三份模板，主机名写成 `SITE_HOST`、`TELEMETRY_HOST` 占位，部署时 `sed` 替换：
  - `stream-map.conf`：给现有 SNI 映射加的一行（遥测主机名到 31446）。
  - `site.conf`：80 端口只回 ACME 验证、其余 301 到 HTTPS；31444（`ssl proxy_protocol`）、`real_ip_header proxy_protocol`；`access_log off`，错误日志写 `/var/log/nginx/nb-site/site-error.log`；HSTS；gzip 文本类型；`location /health/ { return 404; }`；其余反代 `127.0.0.1:3100`，`X-Forwarded-For` 设成 `$remote_addr`（覆盖，不追加客户端给的）。
  - `telemetry.conf`：同上，监听 31446，`access_log off`，错误日志 `nb-site/telemetry-error.log`，没有 HSTS 以外的差别。
  - 多绑一个域名时：DNS 指过来、SNI 映射加一行、证书加一个名字，`server_name` 只做 301 到 `NB_SITE_URL`。站点本身只有一个正式地址（Cookie 作用域、OAuth 签发者与回调都按它）。
- `logrotate/nb-site`：`/var/log/nginx/nb-site/*.log` 每天、留 2 份（至多 3 天）；`/var/lib/docker/containers/*/*-json.log` 每天、留 6 份、`copytruncate`（至多 7 天）。
- `cron`：每晚 03:17 `docker compose exec -T site bun --no-env-file /app/server.js backup`（保留 7 份，缺省）；每天两域名证书 `acme.sh --renew --ecc`。
- `README.md`：首次部署、升级、换回上一版、多绑域名的步骤（每步一两条命令）。

### `packages/nb-site-server/image/Dockerfile`

`FROM oven/bun:1.4.4-slim` 改为带摘要（取本机已拉的那份的 RepoDigest）。

### 主机布局

`/srv/nb-site/`：`compose.yml`、`.env`（0600）、`data/`（0700，uid 1000）、`legacy/site-final.db`（旧站最后一份快照，0700，留 90 天到 2027-03-01）。旧站目录 `/srv/neuro-book-site` 不删，只停服务。

## 4. Spec 与文档改动

- `site.operations`：两条 planned（健康检查只让本机回环访问；写入口的反向代理不记访问日志、错误日志 3 天内轮转）由 Nginx 配置实现，晋升并把证据指向 `deploy/`。
- `nb-site-server/AGENTS.md` 部署一节链接 `deploy/README.md`。
- Task README：更正主机现状；记录上线结果。

## 5. 切片

本地（不动生产）：

1. worktree：`deploy/` 目录与 Dockerfile 摘要；`NB_SITE_RELEASE=1` 构建镜像、`smoke:image`；本机用 `deploy/compose.yml` 加假的环境起一次，就绪检查 200、`docker compose stop` 在宽限内退出码 0。审查后合入 master。

生产（每步单独授权）：

2. **DNS**：在 DNSPod 加 `telemetry.nbook.notnotype.com` 的 A 记录指向主机（开发者自己加）。
3. **准备**（旧站照常运行）：传镜像并 `docker load`；建 `/srv/nb-site` 与 `.env`；给 80 端口加遥测主机名的 ACME 块，`nginx -t` 后 reload；acme.sh 签遥测证书，把两个证书装到 `/etc/nginx/nb-site/tls/`；先拿合成库在主机上跑一次 `legacy-precheck`，核对挂载与权限。改 Nginx 前把 `/etc/nginx` 打包备份。
4. **切换**（旧站停机，几分钟）：照 t12 第 7 节停旧站、取最后快照、`legacy-precheck`、`legacy-import`、起新站；换上 `site.conf`、`telemetry.conf` 与 SNI 映射，`nginx -t` 后 reload；外面验证（见第 7 节）。之后开发者用旧站管理员的原密码登录一次。
5. **收尾**：装 logrotate 与 cron，手动跑一次备份；删掉旧站的 `nbook-access.log` 等不再用的 Nginx 配置文件（日志按原轮转自然过期）。
6. **应用一侧**（master）：遥测插件的 `PRODUCTION_INGEST_ORIGIN` 填 `https://telemetry.nbook.notnotype.com`。

回退：第 3 步出问题，恢复 `/etc/nginx` 备份并 reload，删 `/srv/nb-site`，旧站不受影响。第 4 步 Nginx 出问题同样恢复备份；新站起不来时看 `docker compose logs` 修，开发者已定不回旧站（真要回，旧站目录与数据都还在，`docker compose start` 即可）。

## 6. 验收映射

- `site.operations` 输出 3、4、12，验收 6：第 4 步外部 `curl`（`/` 回网页与安全头；`/health/ready` 从外面 404、主机上 200）。
- `site.operations` 输出 9：第 1 片本机 `docker compose stop` 退出码 0、日志有 `site.stopped`。
- `site.operations` 输出 6：第 5 步手动备份成功、目录里有新的一份。
- `site.telemetry-ingest` 写入口：第 4 步从外面发一份合成的每日上报得 2xx，Nginx 不留访问日志。
- `site.legacy-import`：第 4 步 `legacy-import` 的条数与 t12 记的一致；开发者登录一次。

## 7. 验证

- 第 1 片：`bun run --cwd packages/nb-site-server smoke:image`；`docker compose config` 校验；本机起容器测就绪与停止。不跑 e2e（没改网页与接口）。
- 生产：每步之后 `nginx -t`、`docker compose ps`（healthy）、外部 `curl -sI https://nbook.notnotype.com/`、`curl https://telemetry.nbook.notnotype.com/`（网页不在写入口上发，应 404）、发一份合成上报；`ls /var/log/nginx/nb-site/` 只有错误日志。
- 未验证：社交登录（OAuth 应用还没建）；真实用户的上报（应用一侧填地址后的版本发出去才有）。

## 8. 不做与风险

- 异地备份不做：备份只在本机（`site.operations` 不承诺一节），主机丢了备份一起丢。
- 删除账号靠手工（隐私政策写的 15 天内），开放注册前另做。
- 主机只有 1 核：遥测聚合与登录的密码哈希都在这一核上，量起来以后再看。
- 根分区剩 3.9 GB：新镜像约几百 MB；旧站留下的 15 个镜像（5.5 GB）在第 5 步删掉除最后一个以外的。
- 不动 llmlint 的过期证书与 v2ray-agent，汇报里告诉开发者。
- Nginx 全局的 `error.log`（SNI 分流那一层出错时写）不归这两个虚拟主机管，仍按主机原来的轮转；那一层平时不记客户端地址。
