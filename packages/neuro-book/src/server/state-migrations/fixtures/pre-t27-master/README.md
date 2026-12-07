# 状态迁移夹具：pre-t27-master

由 `scripts/state-fixtures/make.ts` 生成，是迁移测试（`../../upgrade-fixtures.test.ts`、`src/plugins/bots/bots.test.ts`）与发布冒烟的输入；不要手工改，要重新生成。

## 来源

- 检出：`cad3a27e2`，提交 `cad3a27e20a9584b09ebff5ebd27b8488425f183`。
- master 提交 cad3a27e2：t30（设置里新建与删除 bot）已合入、t27 的代码还没有；这份不是发布版（v0.19.2 没有删除功能，没有墓碑与删除标记）
- 生成命令（在 `packages/neuro-book` 下）：`prox bun scripts/state-fixtures/make.ts --ref cad3a27e2 --name pre-t27-master --remove-bot --note "master 提交 cad3a27e2：t30（设置里新建与删除 bot）已合入、t27 的代码还没有；这份不是发布版（v0.19.2 没有删除功能，没有墓碑与删除标记）"`
- 做法：在临时 worktree 里装依赖、起真实服务端（源码入口，空状态根），等缺省 bot 建好，停下；
  服务端运行期间新建一个 bot 并经 `nbook.bots/bots` 的 `remove` 删掉它（墓碑 `.removed-lyra-2/`）；
  停下之后加上下面“手加”的几处，再按文件白名单复制：只收 `user/bots/` 下的普通文件。
- 不收：`agent/identity.key`、`agent/credentials.db`、`agent/requests/`、`logs/`、`storage/user.sqlite`。不放 SQLite：缺省 bot 目录在、记录不在时，由 `.created.json` 补记录。
- 空目录不进 Git，所以夹具里没有空目录（例如没写过记忆的 bot 的空 `memory/`）；比较时只看文件。

## 文件

路径相对夹具根；“真跑”是旧版服务端写下的字节，“手加”是生成脚本在服务端停下后写的（旧版独有的数据，迁移后要在新位置逐字节相同）。

- `user/bots/.removed-lyra-2/.removed.json`：真跑
- `user/bots/.removed-lyra-2/avatar.webp`：真跑
- `user/bots/.removed-lyra-2/persona.md`：真跑
- `user/bots/lyra/.created.json`：真跑
- `user/bots/lyra/avatar-user.png/leftover.txt`：手加。新增：名为 avatar-user.png 的目录残留（头像位置上的目录；里面放一个文件，Git 不记录空目录）
- `user/bots/lyra/avatar.webp`：真跑
- `user/bots/lyra/memory/legacy-note.md`：手加。新增：旧版写下的记忆文件
- `user/bots/lyra/persona.md`：手加。覆盖真跑产出的 persona.md：在末尾追加一段带唯一标记的改动（用户改过人设）
