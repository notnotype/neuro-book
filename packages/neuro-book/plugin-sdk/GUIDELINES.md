# NeuroBook 插件规范

写给要发布插件的作者：仓库怎么命名、清单写什么、版本怎么升、README 与隐私怎么写。怎么写代码、怎么构建见 [README](README.md)。

本文是作者约定，不是产品行为的合同：产品必须做到的事（id 的字符规则、清单字段、安装复制的范围、兼容检查）以 Spec 为准，下面逐条链接过去，不在这里复述。每一条后面标出由谁检查：

| 标记 | 含义 |
|---|---|
| 构建 | `nbooke build` 检查；违反时失败，或给警告但不失败（条文里写明） |
| 安装 | NeuroBook 安装或加载插件时检查；违反时安装被拒或插件不登记 |
| 市场 | 官方市场上线后审核时检查；官方市场尚未开放，第三方市场由各自的维护者决定查不查，眼下没有任何东西检查它 |
| 约定 | 只是约定，没有工具检查；靠作者自觉，用户和审阅的人会按它判断插件是否可信 |

## 1. 命名

- 仓库名和以后的 npm 包名用 `nbook-<名字>`，例如 `nbook-tts`（约定）。目录名同理。
- 清单的 `name`（作者项目 `package.json` 的 `name`）**不带** `nbook-` 前缀：`nbook-tts` 仓库里的 `name` 写 `tts`，插件 id 是 `<发布者>.tts`。`nbooke create nbook-tts` 会自动去掉前缀；显式给了 `--name` 的照原样使用。`name` 以 `nbook-` 开头时构建给警告但不失败：已经发出去的 id 不能改（构建）。
- npm 包名和清单的 `name` 是同一个字段：清单就是构建出来的 `dist/package.json`，发到 npm 时 npm 读的也是它，所以清单写 `tts` 时包名叫不成 `nbook-tts`。眼下没有 npm 安装来源，作者项目是 `private` 的，这一条只管仓库和目录；npm 包名等以后设计 npm 安装来源时再定（约定）。
- 发布者用稳定的身份，例如 GitHub 用户名或组织名的小写。发布之后 id 不能再改，改了就是另一个插件，用户装的旧插件不会升级到它（约定）。
- 保留的发布者：`nbook`、`runtime` 只给内置插件，第三方插件用了会安装失败（安装，见 [plugin-manifest 的“术语与参与者”](../../../docs/specs/runtime/plugin-manifest.md#术语与参与者)）。`my`（`create` 的缺省值）、`example`（本包的示例）、`local`（主题编辑器导出时用）只在本机或示例里用，不要发布；眼下没有东西拦它们（约定，市场以后检查）。
- id 的两段各自的字符规则见 [plugin-manifest 的“输入与前置条件”](../../../docs/specs/runtime/plugin-manifest.md#输入与前置条件)（构建、安装）。

## 2. 目录结构

- 用 `nbooke create` 生成的布局（目录各文件的用途见 [README](README.md) 的“目录结构”）（约定）。
- 锁文件（`bun.lock`）要提交：模板的发布工作流用 `bun install --frozen-lockfile`，没有锁文件时失败（约定）。
- `dist/` 与 `release/` 不提交，发到 GitHub 的插件包由 Release 附件提供（约定；模板的 `.gitignore` 已经排除 `dist/`、`release/`、`node_modules/` 与 `.nbook-dev/`）。
- 不在 GitHub 上的 git 服务例外：打标签的提交里要带上构建产物，仓库根就是 `dist` 的内容，或者提交 `dist/` 目录；都没有时安装报 `source-not-built`（安装，见 [plugin-sources 输出 8](../../../docs/specs/runtime/plugin-sources.md#输出与可观察行为)）。做法见 [README](README.md) 的“别的 git 服务”。
- 一个仓库、一个 Release 只放一个插件：NeuroBook 不支持从一个仓库或一个 Release 里挑插件（约定）。

## 3. 清单字段

- 必须有：`publisher`、`name`、`version`（构建，缺了构建失败）。
- 建议写：`description`（一两句话说插件做什么）、`displayName`（插件页显示的名字；有 `locales/` 时它们写在源语言消息目录的 `manifest` 里，不写在 `package.json`）、`license`（SPDX 写法，见第 6 条）（约定，市场以后检查）。`repository` 写代码仓库的地址（字符串，或带 `url` 的对象；`github:o/r`、`git+https://…`、`git@host:o/r.git` 这些 npm 常见写法都行），构建把它规范成 https 写进清单，认不出时给警告、不写进清单；安装确认框与市场页把它当链接显示（构建，见 [plugin-manifest 的“输入与前置条件”](../../../docs/specs/runtime/plugin-manifest.md#输入与前置条件)；市场以后检查有没有写）。
- `engines.neurobook` 缺省是构建时 SDK 版本的 `^<版本>`；只有用到更新的接口、需要收窄兼容范围时才改（兼容的判定见 [plugin-install 的“边界与兼容”](../../../docs/specs/runtime/plugin-install.md#边界与兼容)，安装）。
- `hostFeatures` 一般不用写：构建把贡献到的内置贡献点补进去；只在用到某个贡献点发布之后才加的字段时手写 `<贡献点 id>/<字段>`。改出分叉版的人给自家多出的接口起名时，不要沿用官方以后可能用的名字，用自己的前缀（构建、安装，见 [plugin-manifest 的“输入与前置条件”](../../../docs/specs/runtime/plugin-manifest.md#输入与前置条件)）。
- `pluginVersions` 写依赖的第三方插件的版本范围；不能列内置插件（安装，见 [plugin-manifest 的“失败与恢复”](../../../docs/specs/runtime/plugin-manifest.md#失败与恢复)）。
- 其余字段的格式与校验见 [plugin-manifest 的“输入与前置条件”](../../../docs/specs/runtime/plugin-manifest.md#输入与前置条件)。

## 4. 版本与兼容

- 版本号是 semver。别的插件依赖你的远程合同、服务键、设置项、公开键或者数据格式发生不兼容的变化时，提升主版本号（约定；依赖你的插件用 `pluginVersions` 写范围，范围不接受新版本时它们在升级后受阻，安装会列出）。
- 同一版本号不能重发：已安装相同版本时安装被拒（安装，见 [plugin-install 的“输出与可观察行为”](../../../docs/specs/runtime/plugin-install.md#输出与可观察行为)）；市场索引里记着每个版本的 sha256，重发同号的内容与它对不上，用户装不上（安装）。
- 开发版本（`nbooke build --dev` 的 `+dev.…`）不能发布：它比同号的正式版本新，装过它之后再装正式版本会按降级处理（约定；构建出的开发版本号规则见 [plugin-api 的“作者工具”](../../../docs/specs/runtime/plugin-api.md#作者工具)）。
- `package.json` 的 `version` 与 `definePlugin` 里的 `version` 要一起改，不一致时构建失败（构建）。

## 5. 发布物

- 用 `nbooke pack`（模板里是 `bun run pack`）打包，插件包 `<id>-<版本>.nbook.zip` 与包说明 `nbook-plugin.json` 总是一起发，都不要改名或改内容：包说明的文件名、id、版本与 sha256 要与包对得上，对不上时这个版本装不上（构建：`pack` 生成并核对；安装：见 [plugin-sources 输出 5、6](../../../docs/specs/runtime/plugin-sources.md#输出与可观察行为)）。
- 发到 GitHub 时两个文件都传成同一个 Release 的附件，标签就是版本号，写成 `v0.2.0`（模板的发布工作流只在 `v` 开头的标签上运行；手动发布时不带 `v` 也能装）：用户写 `@0.2.0` 时先试标签 `0.2.0`、再试 `v0.2.0`，包说明的版本要与它一致（安装，见 [plugin-sources 输出 7](../../../docs/specs/runtime/plugin-sources.md#输出与可观察行为)；模板的发布工作流在标签与 `package.json` 的版本不一致时失败）。
- 发布出去的版本不撤回重发：要修就提高版本号再发（约定）。也不要给旧版本补发 Release：NeuroBook 按 Release 列表从新到旧读（只看最近 10 个），读到第一个兼容的稳定版就停，补发的旧版本排在最前时会被当成最新版装上（约定，后果由安装的选版本规则决定，见 [plugin-sources 输出 7](../../../docs/specs/runtime/plugin-sources.md#输出与可观察行为)）。
- 步骤见 [README](README.md) 的“发布”。

## 6. README 与许可

- 仓库根有 README，写清：插件做什么；在哪里运行（浏览器、服务端、项目实例，见 [README](README.md) 的“运行位置”）；会不会访问网络、写哪些文件；怎么安装（约定，市场以后检查）。`nbooke create` 生成的 README 是这样的骨架。
- 必须有 `LICENSE` 文件，`package.json` 的 `license` 用 SPDX 写法（例如 `MIT`、`Apache-2.0`、`AGPL-3.0-only`）（约定，市场以后检查）。`create` 不替你选许可证，生成的目录里没有 `LICENSE`。
- 安装复制插件目录时，清单有 `files` 字段按它复制，没有就复制整个目录；根目录的 README 与 LICENSE 总是随插件复制（安装，见 [plugin-install 的“输入与前置条件”](../../../docs/specs/runtime/plugin-install.md#输入与前置条件)）。

## 7. 安全与隐私

NeuroBook 对插件是完全信任的：插件能访问全部作品、服务器与本机资源，没有权限模型与沙箱（安装确认框会这样告诉用户，见 [plugin-install 的“输出与可观察行为”](../../../docs/specs/runtime/plugin-install.md#输出与可观察行为)第 2 步）。用户装你的插件，靠的是对你的信任，所以下面这些要自觉做到，它们都没有工具检查（约定，市场以后审阅）：

- 不经用户操作，不把作品内容发出本机；确实要发（例如朗读插件把正文发给云端语音服务）时，在 README 里写明发到哪里、发什么，并且只在用户触发时发。
- 遥测要用户主动打开，缺省关闭。
- 运行时不下载代码来执行：审阅和 sha256 只覆盖发布时的内容，运行时再拉取的代码谁也没看过。
- 密钥（API Key 之类）只写进用户层设置（`<状态根>/settings.json`）：项目层设置在书的目录里（`.nbook/settings.json`），可能被用户提交到 git（见 [configuration](../../../docs/specs/settings/configuration.md) 的层）。声明设置项时只开放 `user` 层：`layers: ["user"]`。
- 写书里的文件经 `@notnotype/nb-plugin-sdk/files`，不直接用 `node:fs` 写书的目录：直接写绕过了变更记录与撤销。
- 插件自己发的网络请求眼下不经应用的代理和镜像设置，用户的网络环境可能让它失败；在 README 里写明插件会访问哪些地址。以后给插件开放网络出口时这一条会跟着改。

## 8. 上架市场

市场的索引由市场的维护者写，作者交的是每个版本的包说明（`nbook-plugin.json`）与插件包的下载地址，做法见 [README](README.md) 的“上架市场”。

- 索引里的版本项就是包说明去掉 `file`、加上 `url`，sha256 与插件包对得上；`url` 是 https，主机不是回环或私网地址（安装：不合格的版本项被跳过，sha256 不符时拒装，见 [plugin-marketplace 的“输出与可观察行为”](../../../docs/specs/runtime/plugin-marketplace.md#输出与可观察行为)）。
- id 不以 `nbook.` 开头：这样的条目被市场客户端丢弃（安装）。
- 市场里只放作者本人发布的插件，不放别人插件的改版而沿用原来的 id：id 相同时用户分不出是谁发的（约定）。官方市场开放后，官方市场里有的 id，按 id 安装只看官方市场（安装）。
- 版本被市场封禁后，从这个市场装的插件下一次启动起不再加载（官方市场的封禁对所有同 id 的插件生效）。修好后发新版本，不要求市场撤销旧版本的封禁（约定）。
- 官方市场的审核（来源仓库、发布者身份、README、遥测与网络访问的声明）、签名与发布者认证、评级：等官方市场的设计定下来以后补写，现在索引里的这些字段只保留、不检查（市场）。

## 附：由谁检查，一览

| 条 | 构建 | 安装 | 市场 | 约定 |
|---|---|---|---|---|
| 1 命名 | `name` 带 `nbook-` 前缀给警告 | 保留发布者、id 段规则 | `my`、`example`、`local` 不得发布 | 仓库名、发布者稳定 |
| 2 目录结构 | | 别的 git 服务要有构建产物 | | 锁文件提交、`dist/` 不提交、一个仓库一个插件 |
| 3 清单字段 | 缺必需字段失败 | 清单校验、`engines.neurobook`、`pluginVersions` | `description`、`license`、`repository` | 显示名 |
| 4 版本与兼容 | `version` 与 `definePlugin` 一致 | 同版本不重发、降级提示、市场索引的 sha256 | | 主版本号的含义、开发版本不发布 |
| 5 发布物 | `pack` 拒绝开发版本、核对能否安装 | 包说明与包对得上，标签与版本一致 | | 不撤回重发 |
| 6 README 与许可 | | | README、LICENSE、SPDX | 内容 |
| 7 安全与隐私 | | 完全信任的告知 | 审阅 | 全部要求 |
| 8 上架市场 | | 版本项格式、sha256、`nbook.` 开头的 id 丢弃 | 审核、签名、评级（预留） | 不冒充别人的 id |
