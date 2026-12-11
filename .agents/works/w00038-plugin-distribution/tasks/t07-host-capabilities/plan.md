# t07 实施计划：宿主特性声明与检查、主题声明宽容读取

## 0. 待开发者确认的事

先定义几个词。“宿主能力”在仓库里已经有意思：宿主给插件的服务（例如 `projectsKey`，见 [`runtime.services`](../../../../../docs/specs/runtime/services.md)）。本 Task 说的东西另叫“宿主特性”，免得一个词两个意思。

| 词 | 意思 |
|---|---|
| **宿主特性** | 一个字符串名字，表示这一份 NeuroBook 有某样插件能用的东西。名字有两种：内置插件提供的贡献点 id（例如 `workbench.themes`）；贡献点在发布之后加的可选字段，写成 `<贡献点 id>/<字段>`（例如以后官方加了玻璃效果就是 `workbench.themes/glass`）。 |
| **宿主特性表** | 这一份 NeuroBook 有的全部宿主特性，写死在平台档案里，随版本发布。分叉版改了宿主就改这张表。 |
| **需要的宿主特性** | 清单新字段 `hostFeatures: string[]`：插件要哪些宿主特性。 |
| **贡献点** | 清单 `contributes[].capability` 写的那个 id（字段名叫 capability，是历史名字，指贡献点）。 |

要确认的四条（都写了推荐）：

1. **需要的宿主特性由构建自动补，作者也能手写。** 构建预设把插件贡献到的、SDK 认得的内置贡献点自动写进 `hostFeatures`；作者在 `package.json` 的 `hostFeatures` 里补字段级的特性。这样分叉版的 SDK 构建出来的插件自动带上 `workbench.theme-stages`，官方版一看就知道缺什么。另一种做法是不加字段、安装时从清单的 `contributes` 推算：分不出“宿主没有的贡献点”和“别的第三方插件提供的贡献点”（后者合法，没装时贡献挂起），而且市场与 GitHub 选版本时还没下载清单，推算不了，所以不推荐。
2. **已发布、没有 `hostFeatures` 的插件不检查。** 冬季主题 0.1.x 照旧能装上官方版：主题宽容读取后配色生效，`stageProvider` 字段被忽略；浏览器入口因为导入了官方 SDK 没有的 `stageProvider` 而激活失败，插件页那一行写出原因。作者用新 SDK 重新构建以后才被拦在安装前。
3. **缺宿主特性按“不兼容”处理，沿用 `incompatible-engine` 这个码**，说明改成“需要 workbench.theme-stages，当前 NeuroBook 没有”。安装、更新检查、GitHub 与市场选版本、启动加载、市场搜索都走同一个判断，界面上已有的“不兼容”显示不用另做。另开一个码要改所有显示不兼容的地方，收益只是码名更准。
4. **主题声明宽容的范围：只忽略不认识的字段**，任何一层（顶层、`light`/`dark`、`fonts`、`crop`、`activityBar`、`frame`、`loading`）都算。认识的字段取值不合格（形状不对、引外部资源、路径越界）仍然拒绝整条主题：这些规则防的是主题加载外部资源，放宽它要另想。冬季主题多出来的只有 `glass` 与 `stageProvider`，其余字段的写法与官方一致（核对过它 v0.1.2 的源码），所以只放宽不认识的字段就够它的配色生效。

## 1. Context

开发者 2026-12-09 定（[Work README](../../README.md) 第 23 条）。起因：[`danieldexter.winter-glass`](https://github.com/Danieldexter/nbook-winter-glass) 依赖个人分叉版的 `Look.glass` 与贡献点 `workbench.theme-stages`，分叉与官方都报 0.19.2，`engines.neurobook` 分不出；官方版装上后主题声明整条被拒，浏览器入口激活失败。官方版也支持这两个接口另在 [w00064](../../../w00064-theme-glass-and-stages/README.md) 做。

现状（调研见本 Task 会话记录）：

- 兼容只看 `engines.neurobook` 与“兼容起点到当前版本”是否有交集：`src/plugin-platform/shared/versions.ts` 的 `engineAccepts`，调用点在安装 `backend/inventory.ts`、启动 `backend/startup.ts`、选版本 `backend/sources/select.ts` 的 `pickVersion`（GitHub、git、市场都经它）、更新检查 `sources/updates.ts`、市场搜索 `markets/search.ts`。
- 清单（`nb-runtime/src/plugin-manifest/schema.ts`）没有能力类字段。贡献到不存在的贡献点不拒绝，贡献挂起为 `unknown-point`（[`runtime.plugin-manifest`](../../../../../docs/specs/runtime/plugin-manifest.md) 输出 10）。
- 主题声明 `src/plugins/workbench/shared/themes.ts` 的 `ThemeDeclarationSchema` 与 `LookSchema` 各层都是 `additionalProperties: false`，宿主登记时按它校验（`nb-runtime/src/plugins/host.ts` 的 `schemaProblem`），多一个字段整条 `invalid-declaration`（[`theme.skins`](../../../../../docs/specs/theme/skins.md) 的规则第 4 条）。

## 2. 技术选型

- 去掉不认识的字段：TypeBox 的 `Value.Clean`（仓库已依赖 typebox），按严格的 schema 去掉多余属性；不手写递归。
- 其余无通用问题。

## 3. 关键设计

### 3.1 宿主特性表：`src/plugin-platform-profile.ts`、`src/plugin-platform/shared/profile.ts`

- 平台档案加 `hostFeatures: ReadonlySet<string>`：内置插件定义的全部贡献点 id，加上字段级特性（现在为空）。写成常量，命令行、服务端、SDK 构建都从档案读，不在运行时从已登记的插件推算（命令行安装时没有运行中的宿主）。
- 一条测试把常量与服务端、浏览器、项目三处内置插件定义里的 `contributionPoints` 汇总对比：加了内置贡献点却忘了登记时失败，提示把 id 加进表。
- 名字规则：贡献点 id，或 `<贡献点 id>/<字段>`；字段级的只在贡献点发布之后加可选字段时才登记。

### 3.2 清单字段：`nb-runtime/src/plugin-manifest/schema.ts`、`read.ts`

- 新增可选 `hostFeatures: string[]`（至多 64 项，每项至多 128 字符，去重）。读出的清单类型加 `hostFeatures: readonly string[]`（没写为空）。
- 内核不解释它：内核只管读与校验写法，判断在插件平台（3.3）。

### 3.3 兼容判断：`src/plugin-platform/shared/versions.ts`

- `engineAccepts(host, range)` 换成 `hostAccepts(host, {engines, hostFeatures})`：引擎范围有交集，且需要的宿主特性都在表里。`engineMismatch` 换成 `hostMismatch`，缺特性时说“需要 a、b，当前 NeuroBook 没有”，两样都不满足时两句都写。
- 七个调用点照改；`Candidate`（`select.ts`）加 `hostFeatures`。失败码仍是 `incompatible-engine`（第 0 节第 3 条）。

### 3.4 构建与打包：`src/plugin-platform/build/build-plugin.ts`、`plugin-sdk/plugin-package.ts`

- 构建：`hostFeatures` = 作者 `package.json` 里写的，并上插件贡献到的、在 SDK 档案的宿主特性表里的贡献点 id；排序去重后写进 `dist/package.json`。作者写了表里没有的名字时给警告（“当前 SDK 对应的 NeuroBook 没有 X，装不上”），不失败：分叉版的作者可能用官方 SDK 构建、装到分叉版上。
- 打包：包说明加可选 `hostFeatures`（从清单抄）；`pack` 的“解开再核对能否安装”自然带上这条检查。
- 包说明与市场版本项的读取（`shared/package-format.ts`）收这个字段；旧的包说明没有它，选版本时当作空，下载后安装再按清单检查一次。

### 3.5 主题宽容读取：`src/plugins/workbench/shared/themes.ts`

- 贡献点登记用宽松的一份 schema（同样的字段，各层允许多余属性），宿主的 `schemaProblem` 不再因多余字段拒绝。
- `themesPoint.validate` 与“我的主题”共用的 `declarationProblem` 先用严格的 schema 做 `Value.Clean` 得到只含认识字段的声明，再跑现有的取值规则；所以不认识的字段里有 `url(` 也不会让主题被拒（它根本不被使用）。
- 用到声明的地方（主题列表、应用主题、编辑器读入）都读清理后的那份：在 `themes.ts` 出一个 `knownDeclaration(declaration)`，主题列表建立时调用一次，不在各处各清一遍。
- 诊断：浏览器端主题列表建立时，对每条有被忽略字段的主题记一条 `workbench.theme.unknown-fields`（warning，带主题 id 与字段路径，例如 `light.glass`、`stageProvider`），同一主题同一组字段一个窗口只记一次。服务端不记：服务端不用主题声明。

### 3.6 显示：插件页与命令行

- 不新增界面元素：确认框、详情、市场列表已有的“不兼容”文字改用 `hostMismatch` 的说明。
- 插件详情的贡献摘要旁不列需要的宿主特性（插件页已经够满）；命令行没有单个插件的详情命令，`plugin list` 不加列。

## 4. Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| `runtime/plugin-manifest.md` | 字段表加 `hostFeatures`；术语加“宿主特性” |
| `runtime/plugin-install.md` | 兼容判断加宿主特性（输出 2 第 1 步、输出 8 第 1 步、失败码说明、边界与兼容） |
| `runtime/plugin-sources.md` | 包说明加 `hostFeatures`；选版本的“兼容”含宿主特性 |
| `runtime/plugin-marketplace.md` | 版本项随包说明带 `hostFeatures` |
| `runtime/plugin-api.md` | 作者工具：构建自动补 `hostFeatures`、未知名字的警告；宿主特性表在哪里看 |
| `theme/skins.md` | 规则第 4 条：不认识的字段忽略并记诊断；认识的字段不合格仍拒绝 |
| `theme/editor.md` | “我的主题”读入时同样忽略不认识的字段 |
| `plugin-sdk/README.md`、`GUIDELINES.md` | “兼容”加一段：宿主特性是什么、分叉版怎样加名字 |

## 5. 切片

代码在 worktree `.worktree/w00038-t07-host-features`（分支 `feat/w00038-t07-host-features`），Spec 在主工作区 master 上写。

1. **S1 主题宽容读取**（3.5）。独立于其余，先做。验证：`bun test src/plugins/workbench/shared/themes.test.ts` 与主题相关的 dom 测试、`user-themes` 测试。
2. **S2 宿主特性表与兼容判断**（3.1–3.3）。验证：`bun test src/plugin-platform`、`nb-runtime` 的清单测试。
3. **S3 构建、打包与显示**（3.4、3.6）。验证：`bun test plugin-sdk/build-plugin.test.ts plugin-sdk/plugin-package.test.ts src/cli/cli.test.ts`。
4. **收口**：快速审查（Sonnet，涉及清单格式与跨进程合同），`test:affected`，第 7 节的 e2e。

## 6. 验收映射

Spec 条目号写进 Spec 时定，这里按行为列：

| 行为 | 覆盖 |
|---|---|
| 主题多出顶层与 Look 里的字段：接受，配色生效，诊断记一次、带字段路径 | `themes.test.ts`、主题列表的 dom 测试 |
| 不认识的字段里有 `url(`：接受；认识的字段有 `url(` 或形状不对：仍拒绝 | `themes.test.ts` |
| “我的主题”读入带多余字段的 JSON：同上 | `user-themes` 测试 |
| 宿主特性表与内置插件的贡献点一致 | 新的一致性测试 |
| 清单 `hostFeatures` 的写法校验 | `nb-runtime` 清单测试 |
| 缺特性：安装被拒、启动不加载、选版本跳过并给出“最新不兼容”、市场搜索标不兼容，说明写缺什么 | `inventory`、`startup`、`select`、`updates`、`search` 的测试 |
| 没写 `hostFeatures` 的旧插件照常 | 同上各一条 |
| 构建自动补贡献到的内置贡献点；作者写了表外名字给警告、退出码 0；包说明带上 | `build-plugin.test.ts`、`plugin-package.test.ts` |

## 7. 验证

- 合入前跑的 e2e：`themes.e2e.ts`（主题列表与应用）、`plugin-sources.e2e.ts`（选版本与不兼容的显示），共 2 个文件；开工前在起点各跑一遍作基线。
- 手动：用冬季主题 v0.1.2 的 Release 包在开发服务上装一次，看主题能选、配色生效、诊断里有 `light.glass` 等字段；再用改了 `hostFeatures: ["workbench.theme-stages"]` 的同一个包装，看到“需要 workbench.theme-stages，当前 NeuroBook 没有”。截图用亮色。
- 未验证边界：分叉版本身怎样维护它的宿主特性表，只写进作者文档，不在仓库里验证。

## 8. 测试分工

不派 e2e 子代理：没有新的 e2e 文件。

## 9. 不做与风险

- 不做：别的内置贡献点的宽容读取（只做主题，开发者第 23 条的范围）；宿主模块表缺导出时的提前判断（例如 `stageProvider`，要从产物里分析导入，归 w00064 或以后）；插件页列出需要的宿主特性。
- 风险：宿主特性的名字是官方与分叉共用的命名空间。w00064 把 `workbench.theme-stages` 做进官方时，只有声明形状与分叉一致才沿用这个名字，否则另起名，不然分叉构建的插件会被当成兼容。写进 w00064 的 README。
- 风险：自动补贡献点会让以后删掉某个内置贡献点的版本拒装用过它的插件。这正是想要的行为，删贡献点本来就要提兼容起点。
