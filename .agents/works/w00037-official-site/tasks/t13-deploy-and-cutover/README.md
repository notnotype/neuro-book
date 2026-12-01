---
schema: nbook.task/v2
taskId: t13-deploy-and-cutover
status: done
updated: 2026-12-01
---

# 部署与切换

## 目标与范围

生产主机上的 Compose 与反向代理配置（含不留 IP 的那几项）、每晚备份、按固定摘要升级；先在遥测的域名上线，再切站点域名。每一步生产操作另取开发者授权。

合同：[`site.operations`](../../../../../docs/specs/site/operations.md)；[`site.telemetry-ingest`](../../../../../docs/specs/site/telemetry-ingest.md) 的部署前置（写入口不留来源地址）。

## 当前状态

开发者 2026-12-01 说“可以，继续部署”，开工。实施计划见 [`plan.md`](plan.md)。

域名（开发者 2026-12-01）：先用 notnotype.com 下的 `nbook.notnotype.com` 与 `telemetry.nbook.notnotype.com`，以后可以再绑别的域名。站点只有一个正式地址 `NB_SITE_URL`（Cookie 作用域、OAuth 签发者与回调都按它），别的域名在反向代理上 301 过来；遥测写入口的地址会写死在发出去的应用里，要长期保留。

主机（2026-12-01 只读查看）：就是旧站所在的那台 DMIT 机器，1 核、2 GB、根分区剩 3.9 GB。下文 w00053 t08 记的“上面没有现成的 Nginx”不对：主机上的 Nginx 在 443 上按 SNI 分流（同时分给 xray 与 llmlint），新站沿用它，不另装反向代理。证书由 acme.sh 签，原来的续期任务已经不工作（llmlint 的证书 2026-11-12 已过期）。

范围：生产主机上的 Compose 与反向代理配置、每晚备份、按固定摘要升级的脚本；分两步上线：先在遥测的域名上线（旧站不动），再切站点域名（停旧站、导入、切换）。

前置：第一步要 [t06](../t06-telemetry-ingest/README.md)；第二步要 t07 到 t12 全部完成、条款上线（[w00053 t08](../../../w00053-telemetry-feedback-stats/tasks/t08-terms/README.md)）。每一步生产操作（DNS、证书、反向代理、启停服务）动手前另取开发者授权。还没定的：遥测写入口的域名、站点域名是否沿用现在的、异地备份。

从 t05、t06 的审查接过来的（2026-11-24）：

- 升级前的备份用正在运行的那个版本做：新版本的备份命令遇到还没迁移的库会以 `prepare_failed` 失败。
- 能换回去的版本都要带统计的删除任务与备份时的清空（`site.telemetry-ingest` 的边界一节）；发布时的相邻版本验证比的是已部署的那个版本，不只是基准提交。
- 备份目录与每份备份新建时是 0700；把 `backups` 链到另一块盘是允许的。
- 来自 t05 第 7 片：基础镜像按摘要固定、CI 的 Bun 版本与镜像对齐、Compose 的停止宽限 17 秒、数据卷的属主、健康检查与反向代理；CI 的 `site-image` 作业在分支上没实际跑过，合入并推送后看第一次的结果。

- 来自 t07 的计划（2026-11-24）：Better Auth 钉在一个精确的版本上，安全修复不会自动到；发布步骤里加一项“查上游的安全公告与依赖告警”，升级时照账号模块说明里的升级清单重跑那几组用例。

- 来自 t10（2026-11-27）：
  - 部署用的镜像构建要设 `NB_SITE_RELEASE=1`（只认 `1`），例如 `NB_SITE_RELEASE=1 bun run --cwd packages/nb-site-server build:image`：这时隐私政策与服务条款还是占位正文就构建失败。CI 每次的镜像构建不设它，所以 CI 打出的镜像里可能是占位正文，不能直接拿去部署。条款文字来了：删两份正文的 `placeholder` 行，版本改成服务端 `NB_SITE_IDENTITY_TERMS_VERSION` 的值。
  - 镜像里 `NB_SITE_WEB_DIR=/app/web`，进程发网页；压缩、`ETag` 与 HSTS 不由进程做，交反向代理（`site.operations` 不承诺一节）。
  - 网页在启动时解开一次产物目录，换产物要重启进程。

- 来自 w00053 t04（2026-11-30）：进程里多了反馈模块（`site.feedback`），容器的停止宽限按公式从 17 秒改为 19 秒（`nb-site-server/AGENTS.md` 部署一节、`image/smoke.ts` 已改）；Compose 的 `stop_grace_period` 部署时照改。反馈模块的五个配置 `NB_SITE_FEEDBACK_*` 都有缺省值，不设也能起。隐私政策“主动反馈与问卷”一节的版本：新站上线前合入的话并进 2026-12-01 这一版，上线后再合入就改版本日期，并与 `NB_SITE_IDENTITY_TERMS_VERSION` 在同一次部署里一起改。
- 来自 w00053 t08（2026-11-30，开发者定）：
  - 主机是 DMIT 洛杉矶机房的新机器，上面没有现成的 Nginx，要另装反向代理（开工时推荐选哪个）；DNS 在 DNSPod，没开 Cloudflare。站点域名沿用 nbook.notnotype.com，新站上线时旧站下线；遥测写入口 `telemetry.nbook.notnotype.com`。
  - 写入口上线、能收到上报之后，才把 NeuroBook 遥测插件的 `PRODUCTION_INGEST_ORIGIN`（`backend/build.ts`）填成 `https://telemetry.nbook.notnotype.com`。这个地址会写死在发出去的版本里：以后换地址，新版本可以改，但没升级的旧版本仍发往旧地址，所以这个域名要长期保留。
  - 隐私政策已经写死的部署前置：两个域名的反向代理都不记访问日志，错误日志至多 3 天；容器日志轮转至多 7 天；会话时长用缺省 30 天。改了任何一项都要同时改隐私政策并换版本日期。
  - 隐私政策承诺“写信注销，15 天内删除账号”，但账号与管理的 Spec 现在没有删除账号的功能。第一版靠手工删，开放注册前补一个删除账号的命令或管理功能（含去掉处置记录里的身份、用户名不释放）。
  - 旧站快照在新站上线后留 90 天再删。
  - 条款正文的版本日期是 2026-12-01，部署时 `NB_SITE_IDENTITY_TERMS_VERSION` 设成同一个值。英文译稿在 w00053 t08 的 `drafts/*.en-US.md`，官方站加英文界面时放进 `src/legal/en-US/`。

开发者 2026-12-01 定：

- 旧站直接下线：切换时停掉旧站，不准备退回旧站的步骤；旧站快照照旧留 90 天。
- 站点地址、遥测写入口地址这类按部署而变的值都由 Compose 的环境变量填（`NB_SITE_URL`、`NB_SITE_TELEMETRY_URL` 等，见 `site.operations` 的配置表），镜像里不写死。唯一例外是应用一侧发往哪里：`PRODUCTION_INGEST_ORIGIN` 打进发出去的 NeuroBook 版本，不随官方站的环境变量变，写入口上线后在应用里填一次。

来自 t12（2026-12-01，开发者定一步上线）：t11、t12 完成后一次切换，不再先单独上线遥测写入口。导入的切换步骤见 [t12 计划第 7 节](../t12-legacy-import/plan.md)：停旧站，用旧站镜像起一次性容器取最后一份快照，`legacy-precheck`（报出问题就在快照副本上手工处理，不重新起旧站），`legacy-import`，起新站，旧站管理员用原密码登录一次。导入之前不跑 `create-admin`。

第 1 片（2026-12-01，`43a0d0a82`，经合入点 `7fef8c140` 进 master）：`packages/nb-site-server/deploy/`（Compose、环境模板、Nginx、logrotate、cron、步骤说明），Dockerfile 的基础镜像按摘要固定。`NB_SITE_RELEASE=1` 构建出 `nb-site:43a0d0a82`（204 MB），`smoke:image` 通过；本机用 `deploy/compose.yml` 起过一次：healthy、就绪 200、站点主机名回网页、写入口主机名上 404、备份成功、`docker compose stop` 退出码 0 并有 `site.stopped`。改动只是部署配置，没另派审查。没验证：经 docker-proxy 进来的对端是否就是网关 `172.31.0.1`（可信代理按它配），上线后在主机上核对。

第 2 步（2026-12-01）：开发者在 DNSPod 加好 `telemetry.nbook.notnotype.com`。

第 3 步“准备”（2026-12-01，开发者授权）：镜像 `nb-site:43a0d0a82` 传到主机载入（压缩包校验和一致）；建 `/srv/nb-site`（`compose.yml`、`.env` 0600、`data/` 属 uid 1000）；Nginx 先整份打包到 `/srv/nb-site/ops/`，加临时的 `conf.d/nb-site-telemetry-acme.conf`（遥测主机名的 80 端口验证块，切换时删）后 `nginx -t`、reload；acme.sh 签了遥测证书（到 2027-03-01；第一次按缺省走 ZeroSSL 要注册邮箱失败，改 `--server letsencrypt`，部署说明已补），两个证书都装到 `/etc/nginx/nb-site/tls/`。拿 t12 时取的快照在主机的一次性容器里跑 `legacy-precheck`：0 个问题，96 个用户（都有密码）、103 个注册码、95 个用户带注册码，以 0 退出，演练目录已删。旧站照常（外部 200）。

第 4 步“切换”（2026-12-01 11:20 UTC 前后，开发者授权）：停旧站（`docker compose stop`，容器与目录都留着）；用旧站镜像 `VACUUM INTO` 取最后一份快照，放 `/srv/nb-site/legacy/site-final.db`（另一份在 `/srv/neuro-book-site/final/`），留 90 天到 2027-03-01；`legacy-precheck` 0 个问题；`legacy-import` 导入 96 个用户（都有密码）、103 个注册码、95 个用户带注册码，与演练一致；新站 healthy、就绪 200，3100 端口由 docker-proxy 转进容器（可信代理配网关 `172.31.0.1` 的前提成立）。Nginx 先整份打包，换上 `conf.d/nb-site.conf`、SNI 映射加遥测一行，旧站的两份配置与临时验证块挪到 `/srv/nb-site/ops/old-nginx-*`，`nginx -t` 通过后 reload。验证（主机上与本机外部）：`/`、`/account`、`/login` 200，带 CSP 与 HSTS；两个主机名上 `/health/ready` 都 404；写入口主机名上 `/` 404，`POST /v1/daily` 发空对象得 400 `invalid_report`（没发有效上报，免得看板里多一份假安装）；80 端口 301 到 HTTPS；`whoami` 匿名 200；llmlint 不受影响；`/var/log/nginx/nb-site/` 里只有三份空的错误日志。

第 5 步“收尾”（2026-12-01，开发者授权）：装了 `/etc/logrotate.d/nb-site`（`logrotate -d` 读到三份 Nginx 错误日志与容器日志）与 `/etc/cron.d/nb-site`；手动备份一次成功（`backup.done`）；acme.sh 续期试跑回“不到期跳过”；旧站镜像删到只剩停着的容器用的那一个，连同传上去的镜像包与 t12 那份快照，根分区从剩 3.4 GB 到剩 7.6 GB。踩到一处：`docker compose exec -T` 会读标准输入，经 `bash -s` 喂的脚本后半段被它吃掉；cron 行与部署说明都加了 `< /dev/null`。

`site.operations` 的两条 planned（健康检查只对本机、写入口不记访问日志与错误日志 3 天）由部署配置做到，已改为已实现（`a31e58a8d`）。

**换域名（开发者 2026-12-01）**：先说改用 neurobook.net（加了 `@` 与 `telemetry` 的 A 记录），切过去以后开发者问主域名是不是该留给宣传页、还有论坛怎么放。定为：站点（账号、登录、OAuth 签发者）`account.neurobook.net`，以后不再挪；遥测写入口 `telemetry.neurobook.net`；主域名 `neurobook.net` 先 301 到账号站，宣传页做好后换成 Nginx 直接发静态页；论坛、插件市场以后各占子域名（例如 `forum.`、`market.`），经官方站的 OAuth 用同一套账号登录。主机上：三个新名字都用 acme.sh（Let's Encrypt）签了证书；`nb-site.conf` 换成新主机名，`neurobook.net`、`nbook.notnotype.com` 301 到 `account.neurobook.net`，`telemetry.nbook.notnotype.com` 301 到 `telemetry.neurobook.net`（这个地址从没打进发出去的版本，留着跳转只是顺手）；SNI 映射加了三行；cron 续期五个名字；`.env` 改了两个地址后重建容器。验证：`https://account.neurobook.net/` 200 带 HSTS，`/health/ready` 404，`whoami` 匿名 200，OIDC 发现文档的 `issuer` 是 `https://account.neurobook.net`；写入口发空对象得 400 `invalid_report`；三个旧名字都按原路径 301；llmlint 照常。改址前没有人登录过，没有会话失效的影响。

应用一侧（`64a250e65` 合入 master）：遥测插件的 `PRODUCTION_INGEST_ORIGIN` 填 `https://telemetry.neurobook.net`，下一个发行版本起就会发上报（发布流水线的冒烟作业都设了 `NBOOK_TELEMETRY=off`，`release:prepare` 的检查按已填的地址通过）。部署目录补了只做跳转的 `nginx/redirect.conf`。`test:affected` 里 neuro-book 包两条失败（`mount.dom.test.ts` 负载 15 下超时、`ProvidersPage.dom.test.ts` 已知偶发），单独重跑 22 条全过。

官方站图标（开发者 2026-12-01：“不要用个 NB 作为图标”）：标签页图标换成应用的图标，稿纸印章里的 NB 换成白色的图形标志（`e1ee419b7`）；镜像 `nb-site:e1ee419b7` 冒烟通过，按部署说明升级生产（先用旧版本备份、换标签、重建），healthy，外部核对网页发的是新图标、问身份与写入口照常。上一版镜像 `nb-site:43a0d0a82` 留在主机上备换回。同日开发者授权，master 推到 GitHub（`092fe1812..e1ee419b7`，含别的 Work 积着的提交）。

## 下一步

- 开发者用旧站管理员的原密码登录 `https://account.neurobook.net` 一次（之后按同意门槛补交同意）。
- 社交登录（2026-12-01 已接）：开发者建了 Google（项目 `neurobook-516412`，Web 应用）与 GitHub 的 OAuth App，回调地址按 `account.neurobook.net`。四个值经本机家目录的 `nb-site-oauth.env`（0600，不进仓库）传到主机并进 `.env`（改前备份在 `/srv/nb-site/ops/`），重建容器后两家的发起都回上游的授权地址，`redirect_uri` 与权限范围对；Google 带这个客户端跳到它的登录页，没有报客户端或回调不匹配。真实账号走完一次要开发者在浏览器里试（先用密码登录、在账号页关联、再用上游登录）。Google 的密钥曾贴在对话里，开发者在意时可在 Google 后台重置。
- 旧站快照 `/srv/nb-site/legacy/site-final.db` 与 `/srv/neuro-book-site/final/`、停着的旧站容器与镜像，2027-03-01 后删。
- 不在本 Task：llmlint 的证书 2026-11-12 已过期（v2ray-agent 的续期任务坏了），由开发者决定要不要修。
