# t37 关键设计 3.3：构建带预设文件与核对（plan.md 的切片 S2）

路径相对 `packages/neuro-book/`；计划正文 [plan.md](../plan.md) 只留摘要，这里是实施细节。

## 3.3 pkg/plugin-sdk/bots-build.ts（新）、build.ts、build-plugin.ts
- `export const botsBuild: ContributionBuild = {capability: "bots.presets", failure: "bot 预设打包失败", build}`，`CONTRIBUTION_BUILDS = [skillsBuild, botsBuild]`；`ContributionBuild.build` 的输入加 `plugin`（插件 id），skillsBuild 不读它。`nbooke build`、`nbooke dev`、示例构建与作者在测试里调 `buildPlugin` 走同一路径。
- 对每条声明依次做，问题写成 `{path: "contributes.<id>", message}`，message 带字段名：
  1. 同一预设 id 有两份声明：报错（运行时两份都不接受，bots.md 输出 1；读取与构建不查贡献 id 重复，见 verification.md）。id 须以 `<plugin>.` 开头。
  2. `PresetDeclarationSchema` 与 `presetsPoint.validate`（名字、路径形态）。
  3. `check` 核对 persona、avatar、memorySeed（扩展名、大小、数量、普通文件）。
  4. 种子目录里每个文件的相对路径过 `uploadPathProblem`（含 Windows 保留名、冒号、大小写撞名；`nbooke pack` 本来会拒）。
  5. 全部通过才复制到 `out` 同一相对位置。目标已存在时：两边是普通文件且字节相同就跳过，否则冲突报错（`out` 里还有 Skill 步骤的产物，后一步看不出前一步是原样复制还是打包改写，所以只按字节判，不按来源）。
  6. 复制完后对 `realpath(out)` 调 `collectCopyRange(…, null, {})`，得到 `nbooke pack` 与安装会带的普通文件清单：persona、avatar 必须在清单里，memorySeed 下至少一个文件在清单里。否则报“空目录”或“路径含 node_modules、.git 段，打包与安装不会带上”。实施时先核对 `buildPlugin` 写出的 `package.json` 有没有 `files` 字段，有就传进去，让判据与 pack 完全一致。运行时规则不变（装上后空目录本来就不存在，报“不是目录”）。
- 不做：核对 `profile` 指向的 Profile 存在（决定 6）。
- 共用坏输入表：`bots/backend/testing/bad-presets.ts`，每例写“文件布局、声明、出错字段、适用范围（`both` 或 `build`）”：schema、名字、首尾空白、id 前缀、路径形态、扩展名、超限、缺文件、越界、链接属 `both`；重复 id、空种子目录、node_modules 与 .git 段、种子文件名不合属 `build`。presets.test.ts（运行时）与 build-plugin.test.ts（构建）各把表跑一遍。
- 闭包守卫：bots-build.ts 的运行时导入闭包（用 surface.test.ts 同一套 `sourceImports`）不含 `bots/shared/contracts.ts`、不含 nb-runtime 的 remote，防止 SDK 的 build.js 悄悄带上 `botsContract`。
