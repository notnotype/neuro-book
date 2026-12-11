# __DISPLAY_NAME__

__DISPLAY_NAME__ 是 NeuroBook 插件 `__ID__`：在侧栏放一个视图，显示设置里的问候语；命令面板里的“__DISPLAY_NAME__：打个招呼”会让视图里的计数加一。（写一两句话说清这个插件做什么，替换这一段。）

插件在浏览器里运行，不访问网络，不写书里的文件。（按实际情况改：它在哪里运行、会不会访问网络、写哪些文件。）

## 安装

先装 NeuroBook：`bun add -g @notnotype/neuro-book` 装上命令 `nbook`。

运行 `nbook plugin install __PUBLISHER__/nbook-__NAME__`，或者在 NeuroBook 的“设置 → 插件”里安装，来源填 `__PUBLISHER__/nbook-__NAME__`，确认后重启 NeuroBook 生效。NeuroBook 从这个仓库的 Release 里选兼容的最新版本；有新版本时插件页会提示更新。

（仓库不在 `github.com/__PUBLISHER__/nbook-__NAME__` 时改掉上面两处地址。）

## 开发

1. 装依赖：`bun install`。
2. 开发循环：`bun run dev`（`nbooke dev`）：构建、装进开发用的 NeuroBook、随源码改动自动重新构建并重启。
3. 单次构建：`bun run build`，产物在 `dist/`；`bun run build:dev` 构建带开发版本号（`<version>+dev.<时间>`）的产物，装上后按升级处理。
4. 类型检查：`bun run typecheck`。它用的 `vue-tsc` 在 Bun 里认不出 `.vue` 文件，所以按自己的抬头行用 Node 运行，机器上要装有 Node。
5. 发布：提高版本号（`package.json` 与 `shared/contracts.ts` 里的 `definePlugin` 一起改）并提交，再推一个 `v<版本>` 标签（例如 `git tag v0.2.0 && git push origin v0.2.0`）。`.github/workflows/release.yml` 会在 GitHub 上构建、打包（`bun run pack`），把插件包传到这个标签的 Release。

开发用的 NeuroBook 数据放在 `.nbook-dev/`（已被 `.gitignore` 排除），和你日常写书的那一份分开。

目录：

| 文件 | 内容 |
|---|---|
| `plugin.ts` | 插件描述：构建时读它生成清单 |
| `shared/contracts.ts` | `definePlugin`（插件 id、版本、运行位置）、设置分区与设置项 |
| `web/plugin.ts` | 浏览器入口：视图与命令 |
| `web/HelloView.vue` | 视图组件 |
| `locales/<语言>.json` | 界面文字的消息目录：`zh-CN` 是源语言，声明里省略的标题与组件里的文字都在这里 |
| `.github/workflows/release.yml` | 推 `v<版本>` 标签时构建、打包并传到 Release |

怎样写入口、画界面、调试，以及发布前要遵守的插件规范，见 SDK 包里的 `node_modules/@notnotype/nb-plugin-sdk/README.md` 与 `GUIDELINES.md`。

## 许可

（发布前加上 `LICENSE` 文件，并把 `package.json` 的 `license` 写成同一个 SPDX 标识。）
