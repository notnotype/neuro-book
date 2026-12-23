# 夹具：还没有副聊天的状态根

`../../../chats.test.ts` 的升级用例（docs/specs/bots/chats.md 验收 1）从这份状态根起步。不要手工改，要重新生成。

- 来源：master 提交 `cadfa49ce`（`nbook.bots/bots` 合同版本 7，没有 `bot-chats`）的代码真跑，模型是本机的假端点。
- 过程：全新状态根建出 `lyra`，`ensureMain`；跑一轮“第一次来”；再跑一轮“记一笔”，其中写了 `bot://memory/old.md`；把“看到”记到最新；跑一轮“再说一句”（留下 1 条未读）；置顶；停下。每轮之前把手动时钟推进 1 秒。
- `expected.json`：停下之前 `list()` 交回的那一项。
- `state/`：停下之后的状态根，只留主对话的会话目录、`lyra` 的目录（头像是内置的，没有放）与用户层的插件存储。存储用 `sqlite3 user.sqlite .dump` 导成 SQL 文字，测试先照它建库。
- 没收：节点私钥、凭据库、请求记录、设置。
