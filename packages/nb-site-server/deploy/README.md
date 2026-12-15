# 官方站部署

一台主机、一个容器，前面是主机上已有的 Nginx（443 上按 SNI 分流）。行为合同见 [`site.operations`](../../../docs/specs/site/operations.md)；容器的属主、停止宽限与环境缺省见 [`nb-site-server/AGENTS.md`](../AGENTS.md) 的部署一节。

| 文件 | 放到主机的哪里 |
|---|---|
| `compose.yml` | `/srv/nb-site/compose.yml` |
| `env.example` | 填好后存为 `/srv/nb-site/.env`（0600） |
| `nginx/nb-site.conf` | `/etc/nginx/conf.d/nb-site.conf` |
| `nginx/nb-site-novels.conf` | `/etc/nginx/conf.d/nb-site-novels.conf`（独立小说站 HTTPS vhost，不改动账号站 vhost） |
| `nginx/nb-site-market.conf` | `/etc/nginx/conf.d/nb-site-market.conf`（启用插件市场时） |
| `nginx/stream-map.conf` | 各主机一行，加进 stream 层的 SNI 映射 |
| `nginx/redirect.conf` | 只做跳转的域名，按需追加到 `nb-site.conf` |
| `logrotate/nb-site` | `/etc/logrotate.d/nb-site` |
| `cron/nb-site` | `/etc/cron.d/nb-site` |

Nginx、cron 里的 `SITE_HOST`、`TELEMETRY_HOST`、`NOVELS_HOST` 换成真实主机名：

```sh
sed -e 's/TELEMETRY_HOST/telemetry.nbook.example.com/g' -e 's/SITE_HOST/nbook.example.com/g' -e 's/NOVELS_HOST/novels.nbook.example.com/g' -e 's/MARKET_HOST/market.nbook.example.com/g' nginx/nb-site.conf > /etc/nginx/conf.d/nb-site.conf
sed -e 's/NOVELS_HOST/novels.nbook.example.com/g' nginx/nb-site-novels.conf > /etc/nginx/conf.d/nb-site-novels.conf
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

## 升级、条款升版与换回

升级前先看正在运行的镜像到要发的提交之间两件事：`packages/nb-site-web/src/legal/` 改过而版本日期没动的；新增了收集数据的接口而隐私政策没写的。有任一件就先定条款再部署。

```sh
cd /srv/nb-site
docker compose exec -T site bun --no-env-file /app/server.js backup < /dev/null   # 用正在运行的旧版本备份；exec 会读标准输入，脚本里不重定向会吃掉后面的行
# 载入新镜像，把 .env 里的 NB_SITE_IMAGE 改成新标签
docker compose up -d && docker compose ps
```

- **条款升版**：调整 `NB_SITE_IDENTITY_TERMS_VERSION` 时必须同步部署重新构建的前端产物镜像。`serve` 启动时核对 `NB_SITE_WEB_DIR` 与 `NB_SITE_NOVELS_WEB_DIR` 中的 `legal-manifest.json`，与环境变量不一致会以 `legal_version_mismatch` 拒绝启动。
- **备份与异地拷贝**：带对象存储的模块（如小说站封面）会把对象文件硬链接入 `<数据目录>/backups/_blobs/<模块名>/`，并在每次快照目录写入 `<模块名>.blobs.json`。异地备份须连同 `backups/<时间>/` 与 `backups/_blobs/` 一起拷贝；还原时在空的数据目录里放回 `<模块>.db`，并按 `<模块>.blobs.json` 把对象从 `_blobs/<模块名>/` 拷回 `<数据目录>/blobs/<模块名>/` 后再启动。
- **换回上一版**：`NB_SITE_IMAGE` 改回上一个标签再 `docker compose up -d`。只换程序、不回滚数据库；相邻版本可互换（`site.operations` 输出 7），跨了几个版本时先在备份副本上试。
- **涉及一方派生会话（`identity_first_party_grant`）的降级后重升注意**：旧版程序在撤权时不感知 `identity_first_party_grant`。若曾从含 `0005_first_party_session` 的版本临时回退到旧版并发生过撤权，重新升回新版前先停服务并执行 `DELETE FROM identity_first_party_grant;`（清空既有派生会话凭证，避免旧版期间撤销的账号在新版恢复后仍被判有效）。

## 再绑一个域名

站点只有一个正式地址 `NB_SITE_URL`：Cookie、OAuth 的签发者与回调都按它，所以别的域名只做跳转，照 `nginx/redirect.conf` 加一个虚拟主机（文件头写了另外要改的三处）。

换正式地址时改 `NB_SITE_URL` 并重启：已登录的会话失效，Google、GitHub 的回调地址要在它们那边改，接入官方站 OAuth 的外部应用要改签发者。遥测写入口的地址打进了发出去的应用，不随这里改，旧地址要一直留着。

## 宣传首页（`neurobook.net`）静态发布与回滚

宣传首页由 `packages/neuro-book` 的独立构建产出纯静态目录 `dist/site/`（含预渲染 `/download`、`404.html`、`robots.txt`、`sitemap.xml`、`THIRD-PARTY-NOTICES.txt` 与预压缩 `.gz`），由主机 Nginx 直接托管，不经 `nb-site-server` 容器：

1. 在构建机同步发布清单、构建并校验：
   ```sh
   cd packages/neuro-book
   bun run sync:site-release     # 需要拉取最新 GitHub Releases 与 SHA256SUMS 时运行
   bun run build:site
   bun run check:site
   tar -czf /tmp/nb-homepage.tar.gz -C dist/site .
   ```
2. 首次切换或更新 Nginx：先打包备份 `/etc/nginx`，把 `/etc/nginx/conf.d/nb-site.conf` 末尾原 `neurobook.net` 的 `server` 块整段替换为 `nginx/homepage.conf`（包含文件顶层 `http {}` 级的 `nb_homepage_*` 限流 zone 定义；与 `account.neurobook.net` 同听 `127.0.0.1:31444`，不动 `stream.d` 与 80 端口 ACME 块，错误日志落 `/var/log/nginx/nb-site/homepage-error.log` 沿用现有 3 天轮转；限流状态仅驻留共享内存 15 MB 且日志级为 `notice`，不写盘不留访问日志）。
3. 上传压缩包并原子发布/回滚：
   ```sh
   sudo bash homepage-deploy.sh deploy /tmp/nb-homepage.tar.gz
   sudo nginx -t && sudo systemctl reload nginx
   # 故障 1 秒回滚（保留近 3 版，零重启）：
   sudo bash homepage-deploy.sh rollback
   ```

## 启用官方小说站（`novels.neurobook.net`）两步引导、回滚与人工注销

### 两步 OAuth 引导（首次启用）

1. **第一步（未填小说站环境变量）**：先部署新版镜像（含 `0005_first_party_session` 与小说站模块）并确认账号中心健康；若本次包含条款升版，同步把 `.env` 中的 `NB_SITE_IDENTITY_TERMS_VERSION` 调到与镜像 `legal-manifest.json` 一致。
2. **登记 OAuth 客户端**：登录账号中心管理后台 `/admin/clients` -> 登记机密客户端：
   - 名称：`NeuroBook 小说站`（示例）
   - 种类：`机密`（`confidential`）
   - 回调地址：`https://<NOVELS_HOST>/auth/callback`
   - 勾选：`免确认`（`skipConsent`）与`允许一方子域会话检验`（`firstPartySessionIntrospect`）
   - 复制一次性的 `client_id` 与 `client_secret`。
3. **签发证书与挂入 Nginx**：在 80 端口 `server_name` 已含 `NOVELS_HOST` 后，用 acme.sh 签发并安装证书，部署 `nginx/nb-site-novels.conf` 与 `stream-map.conf` 的 `NOVELS_HOST 127.0.0.1:31448`，`nginx -t && systemctl reload nginx`。
4. **第二步（开启小说站）**：向 `/srv/nb-site/.env` 追加：
   - `NB_SITE_NOVELS_URL=https://<NOVELS_HOST>`
   - `NB_SITE_NOVELS_OIDC_CLIENT_ID=<client_id>`
   - `NB_SITE_NOVELS_OIDC_CLIENT_SECRET=<client_secret>`
   - `NB_SITE_NOVELS_SESSION_SECRET=<至少 32 字符随机密钥>`
   然后执行 `docker compose up -d` 并检查 `curl -s http://127.0.0.1:3100/health/ready` 及 `https://<NOVELS_HOST>/api/novels/v1/meta`。

### 快速关闭与回滚

- 仅临时停用小说站（保留账号中心、统计、反馈与数据）：从 `.env` 注释掉 `NB_SITE_NOVELS_URL`、`NB_SITE_NOVELS_OIDC_CLIENT_ID`、`NB_SITE_NOVELS_OIDC_CLIENT_SECRET`、`NB_SITE_NOVELS_SESSION_SECRET` 并 `docker compose up -d`；撤掉 `/etc/nginx/conf.d/nb-site-novels.conf` 并 reload Nginx。`novels.db` 与封面 blobs 完整留在 `/srv/nb-site/data/` 中。
- 回滚到不含 `0005_first_party_session` 的旧镜像后再重升时，按上文提示先停服务并清空 `identity_first_party_grant`。
- 回滚到不含 `0006_first_party_subject` 的旧镜像期间登录的用户不会进客户端的用户集（`identity_first_party_subject`），升回后市场对他们的封禁复核记 `unknown`，要他们再登录一次市场才恢复；回退期间市场也只能按旧办法（登录凭证）复核，而新版市场不再存登录凭证，所以回退后旧版市场对新版期间登录的作者不复核。账号与市场同进程同镜像，无升级顺序问题；将来拆成独立进程时先升账号站。

### 账号注销时的人工清理与匿名化流程（`identity.db` + `novels.db` + 封面 blobs）

执行前先跑一次 `backup`，以下数据库操作在停服或单连接事务内完成（确认已执行 `PRAGMA foreign_keys = ON;`）：

1. **账号库（`identity.db`）去身份化与凭据清除**：
   - 账号库设计中 `identity_audit` 具有不可变触发器且外键阻止直接 `DELETE FROM "user"`（同时需要保留原用户名以防冒用）。因此人工注销通过单事务彻底清除登录能力与个人资料：
     - 删除该账号在 `"session"`、`"account"`、`identity_social_link`、`"oauthAccessToken"`、`"oauthRefreshToken"`、`"oauthConsent"`、`identity_first_party_grant` 中的全部行，并向 `identity_first_party_revocation_log` 写入一条该 `user_id` 的撤权记录；
     - 停用该账号名下所有 `identity_invite_code`（写 `disabled_at`）；
     - 清空 `identity_profile` 中对应 `user_id` 的公开资料字段（`bio = ''`, `website = ''`, `avatar_url = ''` 等）；
     - 将 `"user"` 表对应行更新为不可登录的匿名占位（`banned = 1`, `name = '已注销用户'`, `email = 'deleted-' || id || '@deleted.invalid'`, `image = NULL`, `displayUsername = NULL`），保留 `id` 与 `username` 以维持不可变审计完整并防止原用户名被再次注册冒用。
2. **小说库（`novels.db`）私密内容始终清理（严禁直接手工删除共享封面文件）**：
   - 封面对象按内容哈希去重存储，可能被其他作者的同图作品共享，**禁止**直接 `rm /srv/nb-site/data/blobs/novels/<cover_blob_rel>`，否则会破坏其他作品封面并导致后续 `backup` 报 `blob_failed`。
   - 先记录待清私密作品与未发布草稿的 `cover_blob_rel`，在事务内将对应 `cover_blob_rel` 写入 `deleted_blobs (rel_path, deleted_at)`（`INSERT OR IGNORE`），再按 `comments -> import_items -> import_sessions -> publish_idempotency -> chapter_revision_blocks -> chapter_revisions -> chapter_drafts -> chapters -> volumes -> works` 逆序删除对应行（`novels.db` 未启用 `ON DELETE CASCADE`）。服务重启后由 `purge` 定期任务在全表零引用复查与宽限期后安全回收无引用封面文件。
3. **小说库（`novels.db`）已公开作品与评论（按用户在核实邮件中的指示二选一）**：
   - 若用户要求**一并删除**：同样先将待删公开作品的 `cover_blob_rel` 登记入 `deleted_blobs`（不直接删文件），再按上述依赖逆序删除该 `author_id` 名下 `works` 及其关联表记录；对其在其他作品下发表的评论，**必须同时检查 `parent_id` 与 `reply_to_comment_id` 两类外键引用**——仅当既无其他评论以 `parent_id = c.id` 指向它、也无其他评论以 `reply_to_comment_id = c.id` 指向它时才可直接 `DELETE`，其余被指向的评论改写为去身份占位（`author_id = 0, body = '', author_deleted_at = <当前毫秒时间戳>`）；最后删除 `author_profiles`、`bff_sessions` 中对应 `user_id` 行。
   - 若用户要求**保留公开内容并去身份化**：将 `author_profiles` 中对应 `user_id` 的 `username` / `display_name` 替换为已注销占位（例如 `deleted_<uid>` / `已注销用户`）并删除 `bff_sessions`；其余公开作品与评论保留结构关联。
4. **核验与重启**：清理完成后对 `identity.db` 与 `novels.db` 分别执行 `PRAGMA foreign_key_check;` 核验零违例，再启动服务并抽检公开页与 `/health/ready`。

## 启用官方插件市场

行为合同是 [`site/market.md`](../../../docs/specs/site/market.md)。

### 第一次启用

1. 部署含市场模块的镜像，不填市场的变量，确认站点健康。
2. 在账号中心 `/admin/clients` 登记机密客户端（勾“免确认”与“允许一方子域会话检验”），回调地址 `https://<MARKET_HOST>/auth/callback`，记下 `client_id` 与 `client_secret`。
3. 生成签名私钥，放进 `/srv/nb-site/secrets/`，让容器里的用户（uid 1000）可读、别人不可读：

   ```sh
   openssl genpkey -algorithm ed25519 -out /srv/nb-site/secrets/market-signing-key.pem
   chown 1000:1000 /srv/nb-site/secrets/market-signing-key.pem && chmod 0400 /srv/nb-site/secrets/market-signing-key.pem
   openssl pkey -in /srv/nb-site/secrets/market-signing-key.pem -pubout -outform DER | tail -c 32 | base64 | sed 's/^/ed25519:/'
   ```

   最后一条打印的公钥（`ed25519:…`）要写进应用的内置信任名单。私钥丢了就换不回来：离线另存一份，它不进数据目录的备份。
4. 先让 80 端口的 ACME 块认市场主机（`nb-site.conf` 里第一个 `server_name` 已含 `MARKET_HOST`；主机上已有的旧文件要手工加上，`nginx -t && systemctl reload nginx`），再用 acme.sh 签证书并安装（做法见上文“证书”）；然后放 `nginx/nb-site-market.conf`，在 `stream-map.conf` 的映射里加 `MARKET_HOST 127.0.0.1:31450`，`nginx -t && systemctl reload nginx`。
5. 在 `/srv/nb-site/.env` 追加 `env.example` 里市场那几项，`docker compose up -d`。检查 `curl -s http://127.0.0.1:3100/health/ready`：`details.market.lastSignedAt` 有值、`lastPublishError` 是 null。
6. 冒烟网页（镜像里的 `NB_SITE_MARKET_WEB_DIR=/app/market-web` 已设好，不用另配）：`curl -s https://<MARKET_HOST>/` 是 HTML；`curl -s -o /dev/null -w '%{http_code}\n' https://<MARKET_HOST>/plugins/acme/demo` 是 200（深链回 index.html）；`curl -s https://<MARKET_HOST>/api/market/v1/catalog/featured` 是 JSON。公开目录按来源地址限流（每分钟 120 次），来源地址取自 `NB_SITE_TRUSTED_PROXIES` 认的反向代理的 `X-Forwarded-For`：这一项没写对时所有访客共用一个桶，目录很快回 429。再从两个不同的外网地址各请求一次目录，确认互不影响。
7. 回滚到不含市场网页的旧镜像时，市场主机上的网页变成 404，接口、索引与签名不受影响；插件客户端照常工作。

### 应急封禁

不经网页登录，服务在不在跑都能用；服务在跑时一分钟内体现在索引里。

```sh
docker compose exec -T site bun --no-env-file /app/server.js market ban <插件 id> '<版本范围，整个插件写 *>' --reason '<公开理由>' --note '<内部备注>'
```

封掉某个账号的插件时，在账号中心封禁账号之外，同时在市场里冻结它的发布者名：市场每小时才复核一次账号状态。

### 从备份恢复

恢复只换回库文件，`market/public/` 里已经签出的两个文件留着；整个数据目录丢了时，启动前先把从公网或客户端缓存拿到的最后一份索引与 `.sig` 放回 `market/public/`。

1. 照上面的备份与恢复步骤换回 `market.db`（`hosted` 模式连 `blobs/market/`）。
2. 启动服务。它发现盘上的索引比库新，继续对外发那一对，健康检查报 `details.market.restorePending: true`。
3. 先不带 `--apply` 看差异（这一步已经补回封禁），再带 `--apply`：

   ```sh
   docker compose exec -T site bun --no-env-file /app/server.js market import-bans /data/market/public/nbook-marketplace.json
   docker compose exec -T site bun --no-env-file /app/server.js market import-bans /data/market/public/nbook-marketplace.json --apply
   ```

4. 到管理页处理退回“待批准”的版本；`extraBans`（库里有、索引里没有的封禁）确认后手工撤销。

第一次（不带 `--apply`）的输出里还有两项只列不动的：`unknownPlugins`（备份之后才登记的插件，作者要重新占名、登记）与 `heldVersions`（索引里有、库里没收录的版本，在管理页批准）。`--apply` 之后市场按库重新发布，没处理的这两类从索引里消失；`unknownPlugins` 里的发布者名要先留意，别人也能占。

命令用库里记的公钥验索引；换过签名钥而库还是旧公钥时会验不过。

### 签名时钟卡住

本机时间曾经跳到未来并签过一次时，时间改回后市场拒绝签名（健康检查 `lastPublishError: clock_behind`），直到时间追上。核对时间正确后停服务，删掉 `market/public/` 下两个文件，并清掉库里的记录：`sqlite3 /srv/nb-site/data/market.db "DELETE FROM market_meta WHERE key='last_generated_at'"`，再启动。见过那份“未来”索引的客户端会把新的当回放拒收，直到时间越过它。
