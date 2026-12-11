# 审查 af81348ba（w00038 t05 S4、S5）

范围：plugin-sdk 的发布工作流、create-plugin 换名、README“发布”、GUIDELINES 第 2/3/5/8 条与一览表。核对对象：主工作区 Spec（plugin-sources、plugin-marketplace、plugin-manifest）与 worktree 实现（github.ts、git.ts、select.ts、plugin-package.ts、cli）。已跑 template.test.ts 的“模板的脚本与忽略清单”用例通过；`bun -p`、`${GITHUB_REF_NAME#v}` 本机实测可用。

## R1 应改：安装链接的规则出处写错
- 位置：plugin-sdk/README.md“自己办一个市场”最后一条，“规则见 plugin-marketplace 输出 17”。
- 问题：这一条同时讲了添加市场链接与 `nbook://install?source=<id>`，句尾只给输出 17。输出 17 只管 `nbook://market/add`；安装链接的格式与拒收在 plugin-sources 输出 22（上文“发到 GitHub”一节已链了它），“官方市场里有这个 id 时只装官方的”在 plugin-marketplace 输出 6。
- 依据：plugin-marketplace.md 输出 6、17；plugin-sources.md 输出 22。
- 建议：句尾改成“添加链接见 plugin-marketplace 输出 17，安装链接见 plugin-sources 输出 22，按 id 安装谁优先见 plugin-marketplace 输出 6”。

## R2 应改：`nbook://install?source=<id>` 链接要求用户已添加该市场，文档没说
- 位置：README 同一条。
- 问题：读者会以为这个链接自己带出市场。实际按 id 安装只在用户已启用的市场里找：官方市场尚未开放，所以现在只对用户已添加过市场的 id 有效，没添加时 `source-not-found`；只有一个第三方市场有时还要用户确认（命令行要 `--yes`）。要让用户一键装，应同时给 `nbook://market/add` 链接，或直接给 GitHub 链接。
- 依据：plugin-marketplace.md 输出 6、2；输出 4（官方市场尚未开放）。
- 建议：补一句“用户要先添加这个市场，链接不会替他添加”。

## R3 应改：标签“可以不带 v”，但模板工作流只在 `v*` 标签触发，且不会提示
- 位置：GUIDELINES.md 第 5 条第二点（“标签就是版本号，可以带 v”）、README“发到 GitHub”第 3 步、template/_github/workflows/release.yml 的 `on.push.tags: ["v*"]`。
- 问题：文档承认 `0.2.0` 这种无 v 标签是合法写法（SDK 选版本也先试它），但作者按模板推 `0.2.0` 标签时工作流不触发，什么也不发生，没有报错。校验步骤里 `${GITHUB_REF_NAME#v}` 其实已支持无 v 的写法，只是触发条件挡掉了。
- 依据：release.yml 第 8 到 10 行；github.ts 第 224 到 226 行（`@sel` 试 `sel` 与 `v<sel>`）。
- 建议：二选一。文档写明“模板的工作流只认 `v<版本>` 标签”；或触发条件加 `"[0-9]*"`。前一种更省事，GUIDELINES 同条补半句即可。

## R4 应改：只在 Spec 里的非目标“私有仓库、GitHub 令牌”，作者文档没提
- 位置：README“发到 GitHub”第 4 步与“别的 git 服务”。
- 问题：README 只对 git 来源提了“没有现成凭据时取不到仓库”。GitHub 来源读 `releases.atom` 与 Release 下载地址，不带令牌，私有仓库或私有 Release 装不上；作者若用私有仓库发布，只会在用户那里得到 `source-not-found` 之类。GitHub 来源和上架市场用的 `url` 也都只能是公开可下载的。
- 依据：plugin-sources.md“不承诺”的“GitHub 令牌与私有仓库”；输出 7（不调用 REST API，无认证）。
- 建议：在“发到 GitHub”末尾加一句“仓库和 Release 必须公开；不支持令牌与私有仓库”。

## R5 可选：git 来源的“只看最新标签、不往回找兼容旧标签”未写，且 `<仓库地址>` 写法有歧义
- 位置：README“别的 git 服务”第二段。
- 问题：(a) 前文对 GitHub 写“装兼容当前版本的最新稳定版”，读者会同样理解 git 来源；实际 git 只取最新的一个稳定 semver 标签，它不兼容时直接 `no-compatible-version`（提示里带“可以写 #<旧标签>”），不往回找。把 engines 提高后的新标签会让旧 NeuroBook 用户装不上，这对作者是有意义的限制。(b) `git+https://<仓库地址>` 里 `<仓库地址>` 若读者填完整 URL（含 `https://`）会写出 `git+https://https://…`；写成 `git+https://<主机>/<路径>` 更不易错。
- 依据：plugin-sources.md“已知限制”第二条、输出 8；git.ts resolveGit 的 `incompatible` 文案（第 596 行附近）。
- 建议：加一句限制，改占位写法。

## R6 可选：预发布版本的安装方式没写
- 位置：README“发到 GitHub”第 3、4 步。
- 问题：文档说带 `-` 的版本“标成预发布”，但没说用户怎样装它：不写 `@` 时选版本会去掉预发布；要写 `<用户>/<仓库>@0.3.0-beta.1`（显式指定，固定）。另外 NeuroBook 按版本号里的 `-` 判预发布，不看 GitHub 的 prerelease 标记，两者不一致时以版本号为准，“标成预发布”只是 GitHub 页面上的展示。
- 依据：select.ts `semver.prerelease` 过滤；github.ts 第 224 到 243 行；plugin-sources.md 输出 9、12。
- 建议：补一句“预发布只能显式写版本安装”。

## R7 可选：README 目录结构与“交给用户安装的就是 dist”已过时
- 位置：README“目录结构”代码块（`dist/ 构建产物，交给用户安装的就是它`）；该块也没有新增的 `.github/workflows/release.yml` 与 `release/`。
- 问题：S4 后作者交付的是 `release/` 里的插件包与包说明（或 GitHub Release），不是把 `dist` 交给用户；GUIDELINES 第 2 条又指向这个“目录结构”说明各文件用途，而模板 README 的文件表已经加了 release.yml，这里没跟上。
- 建议：树里加 `.github/workflows/release.yml`、`release/`（不提交），把 dist 那行改成“构建产物，`nbooke pack` 的输入”。

## R8 可选：GUIDELINES 第 4 条仍写“以后市场索引里记着 sha256”
- 位置：GUIDELINES.md 第 4 条第二点；第 3 条“市场以后检查”。
- 问题：市场客户端已实现，`以后` 与第 8 条（已写了索引里 sha256 对不上时拒装）不一致；“市场以后检查”指官方市场审核，宜与表头“官方市场上线后审核”用词一致。
- 建议：改成“市场索引里记着每个版本的 sha256，同号换内容重发时用户装不上”。

## R9 可选：“一个仓库一个插件、插件在仓库根”的适用范围写宽了
- 位置：GUIDELINES.md 第 2 条末项与一览表第 2 行的“安装：……一个仓库一个插件”。
- 问题：(a) Spec 只是“不承诺”多插件与子目录插件，没有任何检查去拒绝它；表里把它记在“安装”列，会让人以为安装会查。(b) 对 GitHub Release 来源，插件源码在仓库哪个子目录无关，只要 CI 里能 build 出 dist 并传 Release；“在仓库根”只对 git 来源（根或 `dist/`）成立。
- 依据：plugin-sources.md“不承诺”；git.ts findBuild（根或 dist/）；github.ts 只读 Release 资源。
- 建议：改成“git 来源要求插件在仓库根（或 `dist/`）；一个 Release 只放一份包说明，所以一个仓库一个插件”，一览表该处挪到“约定”列。

## R10 可选：手动发布时 `release/` 里会堆着旧版本的包
- 位置：README“发到 GitHub”第 3 步“把 release/ 下的两个文件传成 Release 的附件”。
- 问题：`nbooke pack` 只往输出目录写新文件，不清空（plugin-package.ts 只有 `mkdir`），本机连发几个版本后 `release/` 里有多个 `.nbook.zip`，按“下面的两个文件”或 `release/*` 传会传上旧版本的包。CI 上是全新目录，不受影响。
- 建议：手动流程里写“先删掉 `release/`”，或指明传 `release/<id>-<版本>.nbook.zip` 与 `nbook-plugin.json`。

## R11 可选：工作流里 Bun 版本不固定
- 位置：release.yml 的 `oven-sh/setup-bun@v2`、`bun install --frozen-lockfile`。
- 问题：不指定 `bun-version` 时取最新版；作者本机的 Bun 与 CI 的不同时，锁文件格式或解析差异会让 `--frozen-lockfile` 在 CI 上失败，或装进不同的依赖（README 说“CI 与本机能对出同一个 sha256”只在 dist 相同的前提下成立）。
- 建议：可选写 `bun-version-file: package.json`（读 `packageManager`）或注释提醒作者按本机版本固定。不影响本次合入。

## R12 可选：market `name` 的写法说明略重
- 位置：README“自己办一个市场”第一条。
- 问题：写“顶层的 name 只用小写字母、数字与连字符”。Spec 里 name 不合写法只记一条问题，不让索引失败；同时 `official` 与 Windows 保留名加 `-m`。读者不会因此出错，只是“必须”的口气比实际严。可以补“不要叫 official”。
- 依据：plugin-marketplace.md 输出 1、2。

## R13 可选：create-plugin 的 RENAMED 用普通对象查表
- 位置：create-plugin.ts `RENAMED[segment] ?? segment`。
- 问题：S4 前只对文件名查表，现在对路径每一段查。若模板里有名为 `constructor`、`toString` 之类的目录或文件，`RENAMED[segment]` 会取到 Object 原型上的成员，`join` 抛 TypeError。当前模板没有这样的名字，不是现存缺陷。
- 建议：`Object.hasOwn(RENAMED, segment)` 或改用 Map。Windows 分隔符（`split(sep)` 对应 `relative` 的原生分隔符）与已有文件拒绝（`.github` 不在 ALLOWED_EXISTING，目录里已有 `.github` 时报“已经有别的文件”）经核对没有问题。

## R14 说明（非问题）：工作流与 Spec 的其余核对结果
- 选版本：“从新到旧读最近 10 个，读到第一个兼容的稳定版就停”与 github.ts 实现一致（Spec 输出 9 的“取最大”只对候选集合成立，输出 7 才是 GitHub 的实际顺序；Spec 两处措辞不同，文档跟实现）。GUIDELINES 的“补发的旧版本排在最前时会被当成最新版”依赖 Atom 的排序，这一点未验证（从代码推断，Atom 的先后由 GitHub 定）。
- `@0.2.0` 先试 `0.2.0` 再 `v0.2.0`、包说明版本须一致、`@` 即固定、`o/r`、`github:o/r`、`nbook://market/add` 只收 https、`nbook://install?source=` 三种来源、封禁范围（官方对所有同 id、第三方只对来源是它的插件）、命令名（`plugin install`、`plugin market add`）、`repository` 规范化、`git add -f dist`、根或 `dist/` 都与 Spec 和实现一致。
- 工作流 YAML：`permissions: contents: write`、`GH_TOKEN`、`gh release view/upload --clobber/create --generate-notes`、`release/*` 通配、`*-*` 判预发布、`bun -p` 读版本、`${GITHUB_REF_NAME#v}` 都能按预期工作（未在 GitHub 上真跑；`bun -p`、变量替换在本机实测）。
- 文档规则：中文、无 `§`、无遗留“t03 完成后的说明”。
