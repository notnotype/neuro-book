/**
 * eval 的全局对象 `canon` 的说明（docs/specs/canon/agent-tools.md 的“eval 里的 canon 对象”）：写进 `docs://eval/canon.md`，排在由参数与
 * `returns` 生成的方法签名之前（agent/resources.md 输出 16）。给模型看的提示词，改了要同步方法的声明与 Spec。插件描述（浏览器也加载）
 * 引它，所以放在 shared。
 */

export const CANON_OBJECT_DOCS = [
    "`canon` 读写这部作品的设定条目。它改的是设定；某一章里发生的变化（剧情）用 `canon_write` 的 `intent: \"story\"` 记。",
    "",
    "- 读了就改：`query`、`get` 交回的 `version` 原样交给 `edit`；同一段代码里连着几次 `edit`，每次带上一次 `edit` 交回的 `version`。`edit` 写成功以后，之前读到的 `version` 作废。读与写之间不做耗时的事：这期间作者改了任何东西，整批拒收（`stale-read`），重读再改。",
    "- `edit` 一次至多 50 项，算一条修订；多的分几次，每次带上一次交回的 `version`。`create` 的 `key`（代号，写 `$代号` 引用）只在同一次 `edit` 里有效，之后用交回的 `ids[代号]`（条目 id）。",
    "- 只打印要用的那一截，例如 `e.fields[\"形象.发色\"]`；整个条目或整批结果打印出来都会进上下文。",
    "- 字段的键是“模块.字段”（显示名，同名时用 id），与 `edit` 的 `field` 同一种写法：读到的键与值可以原样写回。引用读出来是 `{ref, name}`，写回时 `name` 被忽略。有哪些模块与字段用 `canon.schema` 看。",
    "- 位置：缺省读写最新一章的末尾（同条目页的“在看”），`at` 可以换。改设定写回这个值最近一次定下的地方，`edit` 交回的 `results[i].wroteTo` 写明是最初的值，还是哪一章的哪一笔。",
    "- 几笔累出来的数（`accumulated-value`）、不完整的值（`incomplete-field`）、剧情里加进来的列表元素（`element-from-change`）是剧情里的变化，`edit` 改不了：用 `canon_write` 的 `intent: \"story\"` 记一笔，或告诉作者。",
    "- 失败抛 `ToolCallError`：`error.code` 是码，`error.details` 有 `item`（第几项，从 1 数）与 `problems`。失败以后（尤其 `write-unknown`）先用 `canon.history` 核对写上没有，再决定重做。",
    "- 哪本书：每个方法都可以写 `project`（作品的短名，`projects://` 列出的短名）。不写是会话所属的书；会话没有所属的书时必须写。读写别的书时每次都写，包括 `edit`。写了 `project` 的 `query`、`get` 的结果文字行首标“作品：<短名>”，`edit`、`revert` 的结果文字总是标；`version` 不绑书，别拿一本书读到的 `version` 去写另一本。写的名字不是已登记的作品抛 `unknown-project`，没写又没有所属的书抛 `no-project`，错误文字里列出已登记的作品。",
    "- 顶层不要声明叫 `canon` 的变量。",
    "",
    "```js",
    "// 查一批：魔力上千的人物（键以 schema、get 读到的为准）",
    "const {items} = await canon.query({kind: \"人物\", include: {fields: [\"数值.魔力\"]}});",
    "items.filter((e) => e.fields[\"数值.魔力\"] >= 1000).map((e) => e.name)",
    "```",
    "",
    "```js",
    "// 一次建一批，算一条修订；r.ids 是代号到 id",
    "const r = await canon.edit({title: \"建人物\", edits: names.map((name, i) => ({op: \"create\", key: `p${i}`, name, kind: \"人物\"}))});",
    "r.ids",
    "```",
    "",
    "```js",
    "// 按条件改：学院下的人物都加一个别名",
    "const {version, items} = await canon.query({under: \"学院\", kind: \"人物\"});",
    "const r = await canon.edit({title: \"加别名\", version, edits: items.map((e) => ({op: \"aliases\", entry: e.id, add: [`${e.name}同学`]}))});",
    "r.results.length",
    "```",
    "",
    "```js",
    "// 改主文字里的一句：find 照 get 读到的文字一字不差",
    "const e = await canon.get({entry: \"星瑕\"});",
    "await canon.edit({title: \"补一句\", version: e.version, edits: [{op: \"replace\", entry: e.id, field: `text[${e.text[0].block}]`, find: \"她是学生。\", with: \"她是学院的学生。\"}]});",
    "```",
].join("\n");
