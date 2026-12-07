# 状态迁移夹具：v0.19.2

由 `scripts/state-fixtures/make.ts` 生成，是迁移测试（`../../upgrade-fixtures.test.ts`、`src/plugins/bots/bots.test.ts`）与发布冒烟的输入；不要手工改，要重新生成。

## 来源

- 检出：`v0.19.2`，提交 `965c90c5446dcd2da4081623b403c7f1b84ee604`。
- 发布版 v0.19.2 真跑，含缺省 bot
- 生成命令（在 `packages/neuro-book` 下）：`prox bun scripts/state-fixtures/make.ts --ref v0.19.2 --name v0.19.2 --note "发布版 v0.19.2 真跑，含缺省 bot"`
- 做法：在临时 worktree 里装依赖、起真实服务端（源码入口，空状态根），等缺省 bot 建好，停下；
  停下之后加上下面“手加”的几处，再按文件白名单复制：只收 `user/bots/` 下的普通文件。
- 不收：`agent/identity.key`、`agent/credentials.db`、`agent/requests/`、`logs/`、`storage/user.sqlite`。不放 SQLite：缺省 bot 目录在、记录不在时，由 `.created.json` 补记录。
- 空目录不进 Git，所以夹具里没有空目录（例如没写过记忆的 bot 的空 `memory/`）；比较时只看文件。

## 文件

路径相对夹具根；“真跑”是旧版服务端写下的字节，“手加”是生成脚本在服务端停下后写的（旧版独有的数据，迁移后要在新位置逐字节相同）。

- `user/bots/lyra/.created.json`：真跑
- `user/bots/lyra/avatar-user.png/leftover.txt`：手加。新增：名为 avatar-user.png 的目录残留（头像位置上的目录；里面放一个文件，Git 不记录空目录）
- `user/bots/lyra/avatar.webp`：真跑
- `user/bots/lyra/memory/legacy-note.md`：手加。新增：旧版写下的记忆文件
- `user/bots/lyra/persona.md`：手加。覆盖真跑产出的 persona.md：在末尾追加一段带唯一标记的改动（用户改过人设）
