# t13 计划与 planned Spec 的设计审查处理（2026-11-30）

审查对象：[plan.md](../plan.md) 第 1 稿与提交 `f1ab80ae7` 的九份 planned Spec。三份报告：

- 后端 S1–S3，Opus `reviewer`：[design-review-opus.txt](design-review-opus.txt)，13 条，下表记作 O1–O13；
- 后端 S1–S3，omp `@review`：[design-review-omp.txt](design-review-omp.txt)，13 条，记作 omp1–omp13；
- 前端 S4、S5，Sonnet `reviewer`：[design-review-sonnet.txt](design-review-sonnet.txt)，11 条，记作 S1–S11。

37 条去重后 29 条。按 reviewing Skill 的四类（顺序取第一个符合的）：说明没写清 0 条，成立要改 28 条，成立但接受取舍 1 条（交开发者），不成立 0 条。

## 重跑的探针

处理时在 master（`17b1ddcbf`）上用真实宿主重跑，隔离 `HOME` 与临时根，实验文件不进仓库：

| 探针 | 结果 | 对应 |
|---|---|---|
| `plan` 模式下 `echo x > ~/probe.txt` | 放行，`by: "mode:scratch"`，文件写进隔离的 `HOME` | O1 |
| 先建 `session://link` 指向根外，再 `echo x > link/outside.txt` | 第二步放行，`by: "mode:scratch"`，根外的文件被写出 | O5、omp2 |
| `allow-writes` 下第三方写入工具写 `user://`：冷启动与热调用 | 冷 0 次询问、热 1 次 | O9、omp4 |
| 询问前的激活与拒绝 | 入口激活、取 `subjects` 各 1 次；拒绝后工具工厂 0 次 | omp6 |
| 等待中提供方换代 | 判定读 A 代的 `subjects`，执行 B 代，B 的 `subjects` 没调过，日志仍记 `mode:scratch` | omp8 |
| 方言拆分 | `> ~/f`、`> ~root/f`、`> "~/f"` 都是 `literal: true`（加引号与否在结果里分不出，要看原文）；`> ./f` 原样保留 `./`；`builtin cd`、`command cd`、`\cd`、`bash -c 'cd …'`、函数体里的 `cd` 都拆成 `argv[0] === "cd"`；通配符目标分段是 `Glob`，`redirectOf` 不算展开 | O1、omp2、`cd` 规则 |
| web 的 tsconfig 下 `import type {ApprovalCause} from "@notnotype/nb-harness/kit/approval"` | 类型检查失败（类型闭包里有 `Bun.Glob`） | O11 |

## 处理表

| # | 编号 | 标题 | 类别 | 处理 | 改了哪里 |
|---|---|---|---|---|---|
| 1 | O1；omp2 的通配符部分 | 重定向目标以 `~` 开头、带通配符时按相对路径拼，`echo x > ~/.bashrc` 算只写自有目录 | 成立要改 | 未加引号的 `~` 开头、未加引号的通配符目标算“算不出来”；方言的 `redirectOf` 看原文与引号标 `literal: false` | permissions 输出 8、26 与验收 16；plan 的 kit/commands 一节与 S2 用例 |
| 2 | O2 | conversation 输出 60、61 与 w00058 t02 的两条重号 | 成立要改 | 审批来源两条改成末尾追加的 63、64，“审批的来源”一节挪到 62 之后；计划与验收映射一起改 | conversation 输出 63、64、验收 15；plan 的 Context 与验收映射 |
| 3 | O3、omp3、S1 | S3 删三个固定串常量，使用方 `session-host.ts` 在 S5、`permissions.llm.test.ts` 不在任何片里，S3 自己的验证过不了 | 成立要改 | S3 只停止传常量，迁移 `modes.test.ts:120`、`auto-review.test.ts:96`、`permissions.llm.test.ts:82` 改断言 `cause`；常量与 `approvalReason` 的旧分支留到 S5 一起删；S3 到 S5 之间分支不合入、不做界面验收 | plan 的 backend 一节、web 一节、切片表与 S3 验证 |
| 4 | O4、omp10 | `cause.rule.index` 在三层里各指不同的数组，作品层先滤放行、会话层会平移 | 成立要改 | 去掉 `index`，规则来源只留 `layer` 与 `label?`（理由：两张文案表都不读它） | permissions 输出 27 与验收 14；plan 的 kit/approval 一节 |
| 5 | O5、omp2 | 会话目录里指向外面的符号链接让只写自有目录写穿 | 成立要改 | 字面判断通过后用宿主的 `readPath` 核真实位置：已存在的目标解析链接，不存在的看父目录加名字，取不到就不算；真实路径映射回地址后再判一次例外；判定后、执行前换链接写成已知限制 | permissions 输出 26 与验收 16；host-kit 输出 10（宿主 `readPath` 要解析链接）；plan 的 kit/approval 一节 |
| 6 | O6、omp1 | `except` 带结尾 `/` 过不了地址解析；地址等于例外目录本身时没说怎么算；布局展开失败怎么办 | 成立要改 | `except` 写成不带结尾 `/` 的地址；等于例外或在它下面都不算；布局有一项展开不了时这次调用没有自有目录，写诊断 `permission-layout-invalid` | host-kit 输出 10；permissions 输出 26 与诊断名单；plan 的 kit/files、kit/approval、backend 三节 |
| 7 | O7 | `inOwn(layout, address)` 拿到的是未展开的根；`toLowerCase` 挡不住 `ſ` | 成立要改 | `inOwn` 收已展开的 `own`，只在 `kit/approval` 内用，不承诺浏览器可用；名字比较用 `sameSegmentName`（小写、大写两向比），宿主的 `isHostWritten` 共用 | permissions 输出 26；host-kit 输出 10；plan 的 kit/files、kit/approval、backend 三节 |
| 8 | O8、omp12 | 验收映射漏 permissions 验收 11；`cd` 规则出处写成不存在的 `kit/shell`；host-kit 输出 2 的说法不准 | 成立要改 | 映射补验收 11（三种模式，含 `auto` 下审批模型放行后 `permission-denied`）；出处改为 `kit/commands`；host-kit 输出 2 写成“方法名单去掉 `classify`” | plan 的技术选型、验收映射 |
| 9 | O9、omp4 | 取判定对象的短路漏了 `confirmWrites`，冷启动的第三方工具写 `user://` 第一次不问，`yolo` 下也记不到 `overrode` | 成立要改 | 不是读的调用总取判定对象：`effect !== "read" \|\| needsSubjects(规则)` | permissions 输出 9、新增验收 17；plan 的 kit/approval 一节与验收映射 |
| 10 | O10、omp13 | nb-harness 是独立发布的源码包，`kit/files`、`kit/approval` 的不兼容改动没记 | 成立要改 | 列出改名、删除的公开名字；nb-harness 还没有 CHANGELOG，S2 提交时在 w00043 README 登记一行，交下次提版的人按不兼容处理（0.x 提次版本号） | plan 的“Spec 与文档改动” |
| 11 | O11 | `ApprovalCause` 放 `kit/approval`，web 侧 `import type` 让 vue-tsc 失败 | 成立要改 | 类型与 `ApprovalCauseSchema` 放 `@notnotype/nb-harness/kit/shapes`（只依赖 TypeBox），`kit/approval` 再转出；读日志的一方先校验 | permissions 输出 27；plan 的 kit/shapes 一节与 web 一节 |
| 12 | O12 | Windows 上与 `attachments` 等价的名字还有结尾点、空格与 8.3 短名 | 成立要改 | 路径里有段名以点或空格结尾、或形如 `XXXX~N` 的不算自有目录；未在 Windows 上实测，列进未验证边界 | permissions 输出 26；plan 的 kit/approval 一节与验证 |
| 13 | O13 | 写入工具交出的写路径都在自有目录就免问，不看它还交了别的判定对象 | 成立要改 | 交了路径与命令以外判定对象的不算只写自有目录；Spec 写明第三方作者的义务（写入工具若还做别的事，交成判定对象或把等级声明成 `exec`） | permissions 输出 19、26 与“边界与兼容”；plan 的 kit/approval 一节 |
| 14 | omp5 | `cause?: JsonValue` 不会自动满足日志的值合同 | 成立要改 | 钩子交回后对 `cause` 与 `remember` 跑 `jsonProblem`，不合法按钩子失败（`intercept-threw`、`denied`、`intercept-failed`） | runtime 输出 17；plan 的 kernel 一节与 S1 用例 |
| 15 | omp6 | contributions 输出 5 要求先建工具实例，计划只先激活、取对象 | 成立要改 | Spec 改成先激活、从当前一代发布的贡献取 `subjects`，工具实现在批准后第一次执行时才建；探针确认拒绝后工厂 0 次 | contributions 输出 5；plan 的验收映射 |
| 16 | omp7 | 放行来源里的宿主文字不经出站内容映射 | 成立要改 | `toolStarted`、`nestedToolStarted` 的 `approval.cause` 交给 `data` 过滤，`by` 不过滤；存储不过滤 | runtime 输出 97；plan 的 kernel 一节与 S1 用例 |
| 17 | omp8 | 审批通过的是旧一代的对象，执行换成没判过的新一代 | 成立但接受取舍 | 已有行为（用户批准的调用同样），t13 让暴露面变大；写成已知限制，是否堵上交开发者 | contributions 输出 5 的已知限制；plan 的“要开发者定的”第 3 项 |
| 18 | omp9 | `remember: false` 的映射没验证三条宿主来源真的拒绝持久化 | 成立要改 | `permissions.test.ts` 在真实宿主上做出闸门、`user://`、规则文件坏了三种询问，`resolve(allow-session)` 得 `invalid-answer`、没有 `approvalRemembered` | permissions 验收 13 的映射；plan 的验收映射 |
| 19 | omp11 | `autoWrites` 直接替换 `localWrites` 后，一个写会话、一个写作品的 `edit` 两关都不命中 | 成立要改 | `auto` 的免问写按每个写路径各自落在自有目录或 `autoWrites` 算（并集），要求没有其他判定对象 | permissions 输出 19、新增验收 18；plan 的 kit/approval 一节与验收映射 |
| 20 | S2 | e2e 迁移清单漏 `files-explorer.e2e.ts`，`agent-conversation` 994、999 行写成“核对” | 成立要改 | 清单加 `files-explorer.e2e.ts`（1229、1315、1326、1458 行），994、999 行归入要改；合计 8 个文件 | plan 的验证、测试分工 |
| 21 | S3 | 闸门询问的 `cause` 不带模式，后代会话的事项取不到对的模式 | 成立要改 | `cause` 改为 `{kind: "gate", mode}`，`gated` 交回闸门名；文案取 `cause.mode` 经 `modeLabel`，不读会话此刻的模式 | permissions 输出 27；conversation 输出 63 与验收 15；plan 的 kit/approval、backend、web 三节 |
| 22 | S4 | “挪到工具与目标之前、去掉截断”对不上现有结构 | 成立要改 | Spec 改成现有位置：内容区第一行，在标题行之下、命令与预览之前，换行不截断；计划写明不动位置、只核对换行 | conversation 输出 63；agent-conversation-view 的向导句；plan 的 nb-agent-ui 一节 |
| 23 | S5 | `approval-cause.ts` 按类型写，输入其实是未校验的 JSON，表也没有兜底行 | 成立要改 | 入参 `unknown`，先用 `ApprovalCauseSchema` 校验，不合的、表外的组合按没有 `cause` 算；两张表加兜底说明；单测加表外输入。`reason` 仍是 `string`、`approvedBy` 是 `Text`，各沿用所在类型的写法 | conversation 输出 63、64；permissions 输出 27；plan 的 web、nb-agent-ui 两节 |
| 24 | S6 | 放行来源一行没有渲染测试，也没写它在各分支的位置与过渡 | 成立要改 | 画在详情末尾、各分支之外，父子各画各的，换行不截断，出现时淡入；新增 `AgentToolDetail.dom.test.ts`（五种情形）；组件文档写状态与过渡 | agent-conversation-view 的详情句与验收 46；plan 的 nb-agent-ui 一节与 S4 验证 |
| 25 | S7 | 批量里点“以后都允许”会把同范围、`always: false` 的规则询问一并写成 `allow-always` | 成立要改 | `choose` 选“以后都允许”时跳过 `always === false` 的事项；`wizard.test.ts` 加一例 | agent-conversation-view 的向导句与验收 45；plan 的 nb-agent-ui 一节 |
| 26 | S8 | 记住类按钮按来源增减，批量翻页时焦点所在的按钮可能被卸掉 | 成立要改 | 翻页后焦点不在向导里时放回容器（已有的 `focusRoot`）；“拒绝”在 DOM 里一直最后，不动 | agent-conversation-view 验收 45；plan 的 nb-agent-ui 一节 |
| 27 | S9 | 文案表与菜单说明里有解释内部判法的话，英文与长度没有场景 | 成立要改 | 文案缩短（输出 8、63、64 改写，闸门一行不再说“算改动”）；S5 开工前把中英文案交 omp `@designer` 看；Lab 加英文、长 `label`、390 宽的场景 | conversation 输出 8、63、64；plan 的 web、nb-agent-ui 两节 |
| 28 | S10 | 属于视图包的改动写进了 S5，S4 的验证不含它们；Lab 里写死的说明会过期 | 成立要改 | `approvalModeWhileGated` 与 `locales.test.ts` 挪进 S4；审批向导场景加在 `wizard.scenes.ts`，`wizard.scenes.ts:50`、`view.scenes.ts:46` 的写死说明一起更新；别的 Work 的草稿不动 | plan 的 nb-agent-ui 一节、切片表与 S4 验证 |
| 29 | S11 | 放行来源一行对不到某一次调用；旧日志回退的理由说错 | 成立要改 | 详情根加 `data-tool-call-id`；风险一节改写：重启后待处理事项由 recover 收成 `interrupted-before-approval`，升级后不会显示旧固定串，不另留兜底文案 | plan 的测试分工、风险 |

## 交开发者

| 项 | 背景 | 候选 | 推荐 |
|---|---|---|---|
| 第 17 条：审批之后、执行之前提供方换代 | 判定用 A 代的 `subjects`，等用户期间同一插件停了又激活成 B 代，执行的是 B，B 的 `subjects` 没调过，日志仍记 A 的来源。探针在 master 上复现。用户批准的调用今天同样如此；t13 让只写自有目录在普通模式也免问，暴露面变大。触发要在等待中更新或重载同一插件；插件代码在进程里本来就能做任何事，不是挡恶意插件的边界 | A 写成已知限制（contributions 输出 5 已按此写）；B 批准与执行绑定同一代，一代变了以 `tool-unavailable` 结束（改内核审批与工具包装两处）；C 换代时按新一代重新判定、必要时重问（执行前插一次审批，改内核时序） | A：频率低，B、C 都改内核审批与执行之间的合同，代价与收益不对等；要堵上时选 B |
