# t07 实现审查 r1（审查范围 master...HEAD，428546954 到 af5d1cc63）

## 1 应改：缺宿主特性造成的“不兼容”在市场列表、插件搜索（命令行）与 outdated 里仍只显示版本范围，说出矛盾的原因
- 位置：`src/cli/plugin.ts:692`（`searchLine`）、`:461`（outdated）；`src/plugins/plugins/web/components/PluginMarketPage.vue:258`（`subLine`）；`src/plugin-platform/backend/markets/search.ts:106-108` 与 `shared/market-types.ts:45`（`VersionRequirement` 只有 `version`、`engines`，`additionalProperties:false`）
- 问题：plan 3.6 要求“确认框、详情、市场列表已有的不兼容文字改用 hostMismatch 的说明”，实现只改了安装、启动、选版本三处的 `detail`。`MarketSearchItem.newestIncompatible` 仍只带 `engines`，所以一个因缺宿主特性被判不兼容的版本（`engines` 是 `^<当前产品版本>`，宿主接受）在搜索行里写成“没有兼容的版本：1.0.0 要求 NeuroBook ^0.19.2”，而用户跑的正是 0.19.2，前后矛盾；市场页 `market.result.incompatibleLine`（“{{version}} 要求 NeuroBook {{range}}”）同理。插件页的“需新版 NeuroBook”、outdated 的“要求更新 NeuroBook”对官方版缺特性大致说得通，但对分叉版（需要的是自家特性，不是更新的版本）也不准。
- 依据：从代码推断：`search.ts` 的 `itemOf` 用 `pickVersion` 得到 `newestIncompatible`（含 `hostFeatures`），映射回 `MarketSearchItem` 时丢掉了；`grep -rn hostMismatch src` 只在 `select.ts`、`inventory.ts`、`startup.ts`。未复现运行（构造一个版本项 `hostFeatures:["x.y"]`、`engines.neurobook:"^<产品版本>"` 的假市场，跑 `plugin search`，会得到上述行）。没有对应测试。
- 建议：`VersionRequirement` 加可选 `missingHostFeatures`（或直接带 `hostMismatch` 生成的一句说明），搜索行、市场页改成按它显示；缺特性时文案用“需要 X，当前没有”而不是范围。或者在 Spec 与 plan 里明确这里不做、记为已知限制（按 plan 3.6 的现状应是做）。

## 2 应改：除选版本与安装外，各来源把 `hostFeatures` 传进候选的几处没有任何测试，改掉不会失败
- 位置：`sources/github.ts:190`（`candidateOf`）、`sources/git.ts:587`、`sources/market.ts:143`、`markets/search.ts:90`、`sources/updates.ts:364/370/385`、`shared/marketplace-format.ts:166`、`shared/package-format.ts:106`（schema）
- 问题：测试只覆盖 `select.test.ts`（`pickVersion` 直接给候选）、`plugins.test.ts`（安装与启动）与打包。`grep -rln hostFeatures src plugin-sdk e2e` 的测试文件只有 `select.test.ts`、`plugins.test.ts`、`build-plugin.test.ts`、`plugin-package.test.ts`、`host-features.test.ts`。也就是说 GitHub 选版本、git、市场安装、市场搜索、检查更新（含 git 结论的 `GitWire`）、市场索引读版本项（`readVersion` 的 `defined({... hostFeatures})`）、包说明解析，任何一处漏传或写错字段名都不会有测试红。这几处正是“选版本时还没下载清单”的唯一防线（plan 3.3 的第一理由）。
- 依据：见上，`git diff master...HEAD --stat` 的测试文件列表；没有跑变异，从代码与 grep 判断。
- 建议：至少补三类黑盒用例：假市场索引里一个版本带宿主没有的 `hostFeatures`，市场安装得 `no-compatible-version` 且详情写缺什么、搜索里该版本在 `newestIncompatible`；假 GitHub 的包说明同样；检查更新（市场与 git）里这个版本不算 `latest`。再补一条旧检查状态文件（git 结论没有 `hostFeatures`）仍能读出的用例。

## 3 可选：检查状态文件里旧的 git 结论没有 `hostFeatures`，同 `(地址, 标签, 提交)` 的结论永不重算
- 位置：`sources/updates.ts:80-84、98、356`
- 问题：注释写“旧结论只会少拦一次”不准确。结论按 `(url, tag, commit)` 记，标签与提交不变就永远命中缓存，不会再克隆读清单，所以旧结论对应的那个标签会一直被当成兼容、在更新列表里报“有更新”；真正安装时 `resolveGit` 重读清单，会以 `no-compatible-version` 失败。只影响“用新 SDK 构建、带 `hostFeatures`、其标签的结论由旧版 NeuroBook 写入”这个很窄的组合（旧版写入时清单里的字段它读不出来）。
- 依据：从代码推断（`gitConclusion` 无过期；`store.gitConclusion(...) === undefined` 才克隆）。
- 建议：窄场景，记为已知限制并把注释改准即可；要改的话给结论加一个 `hostFeatures === undefined` 视为未命中、重算一次。

## 4 可选：作者手写 `hostFeatures` 的条数与长度上限在构建里没有前置检查
- 位置：`build/build-plugin.ts:199-201`（`readAuthor` 只检查字符串且非空）
- 问题：写超过 64 项或超过 128 字符时，错误要等到 `profile.format.build` 才出现，报“代码定义写不成清单”并带路径 `hostFeatures`，能看懂但不如在 `readAuthor` 里直接说上限。几乎不会发生。
- 依据：从代码推断，未复现。
- 建议：不改也可以；改的话在 readAuthor 的校验里复用 `MAX_HOST_FEATURES`、`MAX_HOST_FEATURE_LENGTH`。

## 已核对、没有问题的点（供处理时参考，不是发现）
- 兼容判断调用点：`grep -rn engineAccepts|engineMismatch` 在非测试源码里只剩 `versions.ts` 自己（被 `hostAccepts`/`hostMismatch` 包着）；安装（`inventory.ts:251`）、启动（`startup.ts:310`）、`pickVersion`（GitHub、git、市场、搜索、检查更新都经它）、GitHub 的 `usable`（`github.ts:262`）都改了，结论同一个函数；插件页升级预览（`preview.ts`）只管 `pluginVersions`，本来就不看引擎，不属于遗漏。`PlatformProfile.hostFeatures` 是必填，tsc 会拦漏填的档案；只有 `NEUROBOOK_PROFILE` 与测试的 `ACME_PROFILE` 两处构造。
- `complete` 语义：`host.ts` 的 `#completion` 按贡献记录缓存，`#descriptorOf`（`declarations.list`/`get`）、`HandleImpl`（`:1227`、`:1415`）都取 `#declarationOf` 的同一份对象，接收者的 `published` 句柄拿到的是 `plan.handle.declaration`（同一对象），所以挂在返回值上的 WeakMap 能读到；`complete` 在 `idPrefix` 之后、`schema` 与 `validate` 之前，抛出（例如 `structuredClone` 遇到不可克隆值）按 `invalid-declaration` 拒绝，不会冒出去；不是对象时原样返回交给 schema。检查视图（`:1814`）给写下的原样，与 `complete` 的文档一致。
- `Value.Clean` 在主题 schema 上的实测（写了临时探针，已删）：`title` 为字符串、语言映射、带 `params` 的文字引用都不被误删；语言映射里不合格的语言标签键、文字引用的错误 `kind`、`colors` 取值不是字符串、`base` 不认识、缺 `light`、`light` 是数组，都原样保留并被 schema 拒绝；`crop.empty`、`crop.marginLeft`、`loading`、`frame` 下的多余键按路径去掉并被记下（`light.loading.zzz`、`light.frame.q`、`crop.empty.zz`）；`colors`/`vars`/`icons` 的任意键不被删；四个内置主题与 `theme-study` 的声明清理后无变化。仅文字引用上多余的键（如 `title.zzz`）也会被去掉并记诊断，符合“任何一层”。
- 旧数据：旧清单与旧包说明没有 `hostFeatures` 时，读出为空数组 / `undefined`，`HostNeeds.hostFeatures` 缺省当空，行为与改前一致；`GitWire` 的新字段可选，旧状态文件照常读（`additionalProperties` 未禁，所以旧版读新文件也不会因这个字段失败）。
- 构建自动补：`neededHostFeatures` 同时取 `manifest.contributes` 与每个 `entries[].contributes`，排除自己定义的贡献点，只计平台表里有的；`early.manifest` 与最终清单贡献相同，所以用 early 的算无遗漏。
- 已跑：`bun test src/host-features.test.ts src/plugins/workbench/themes.test.ts src/plugin-platform/backend/sources/select.test.ts src/plugin-platform/backend/plugins.test.ts src/plugins/workbench/package-io.test.ts`、`plugin-sdk/build-plugin.test.ts -t 宿主特性`、nb-runtime 的 `plugin-manifest` 测试，全部通过。已有断言都能观察到行为（例如 ThemeCatalog 的去重用例，去掉去重会得到两条记录而失败）。
