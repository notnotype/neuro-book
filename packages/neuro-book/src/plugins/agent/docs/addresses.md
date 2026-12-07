# 资源地址

文件工具按资源地址读写，写成 `方案://路径`。路径用 `/` 分隔，不能含 `.`、`..` 或空段。

## 当前这一个

| 地址 | 指向 | 可写 |
|---|---|---|
| `project://` | 本会话所在的书（没有时不可用） | 可写，算作品内容，写入通常要用户批准 |
| `session://` | 本会话的工作区：计划、草稿、脚本 | 可写；`session://attachments/` 是用户上传的附件，`session://artifacts/` 是工具大结果的全文，都只读 |
| `profile://` | 本 Profile 的笔记，跨书保存 | 可写 |
| `tmp://` | 本会话的临时文件，服务端重启后可能被清掉 | 可写 |

工具结果里出现的是完整地址，例如 `sessions://<会话 id>/home/plan.md`，与对应的 `session://plan.md` 是同一个文件。

## 目录

| 地址 | 内容 |
|---|---|
| `projects://` | 已登记的书，`projects://<短名>/…` 读写别的书 |
| `sessions://` | 最近的会话；`sessions://<会话 id>/session.jsonl` 是只读的对话日志，`home/` 是它的工作区（别的会话的只读） |
| `profiles://` | 各 Profile 的笔记（别的 Profile 的只读） |
| `docs://` | 产品文档，只读；插件 SDK 在 `docs://builtin/sdk/` |
| `skills://` | Skill 目录 |
| `user://` | 用户的跨书资产：`AGENTS.md`、`profiles/`、`skills/`；写入要先问用户 |

读一个目录本身（例如 `docs://`）得到它的说明与条目列表。

## 指明一本书

文件类工具（`read`、`write`、`edit`、`glob`、`grep`、`shell`）用地址指明书：`projects://<短名>/…`。设定等作品工具（`canon_*` 与 eval 的 `canon`）用参数 `project`，写同一个短名。会话没有所属的书时（例如 bot 的主对话）两处都要写；会话有所属的书时，不写就是它自己那一本。

没有所属的书的会话里：

- `glob` 的范围只用 `path` 给；写进 `pattern` 只回“没有匹配”。
- `grep` 不给 `path` 只搜会话目录，要搜书时给 `path: projects://<短名>`。
- `shell` 的工作目录是会话目录，也没有 `$NBOOK_PROJECT`；命令里要碰书的文件，写 `projects://<短名>/…`，命令执行时它会换成本机路径。
