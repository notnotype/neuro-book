# NeuroBook 品牌与看板娘

NeuroBook 的代码按 [AGPL-3.0-only](LICENSE) 开源，品牌与看板娘不在其内。本文件说明哪些东西不随 AGPL 授权、别人可以怎样使用它们。自 2026-12-01 起生效；在此之前已经发布的版本里的同一批文件，仍按当时的 AGPL 提供。

Copyright © 2026 notnotype。保留所有权利，下文明确允许的除外。

## 哪些不在 AGPL 内

- **名称与标志**：“NeuroBook”这个名称，标志、字标、应用图标与心情图标。按 AGPL 第 7 条（e）项，本项目不授予任何商标或商号上的权利。
- **看板娘「星璃 · Lyra」**：角色名“星璃”“Lyra”，她的形象与设定（外貌、服装、世界观、人设与说话方式），以及她的全部图像（母版、立绘、插图、场景、表情、头像）和设定文字。

仓库里对应的位置：

| 位置 | 内容 |
|---|---|
| [`brand/`](brand/) | 标志的设计稿、生成工具与成品，看板娘的母版、图集与设定 |
| [`docs/images/readme/`](docs/images/readme/) | README 用的标志、心情图标、Hero Banner 与截图 |
| `packages/neuro-book/src/ui/brand/` 里的 `*.svg` 与 `neurobook-mood.js` | 应用里画标志与心情图标用的图形（同目录的 Vue 组件是代码，按 AGPL） |
| `packages/neuro-book/src/web/public/`、`packages/neuro-book/desktop/assets/` | 网页与桌面版的应用图标 |
| `packages/neuro-book/src/plugins/stickers/builtin/` | 内置表情（星璃两套） |
| `packages/neuro-book/src/plugins/bots/builtin/lyra/` | 星璃的头像与人设 |
| `packages/neuro-book/src/plugins/bots/builtin/general/` | “助手”预设的头像（圆角对话气泡里三个点，NeuroBook 自绘）与“相处方式”人设模板；与标志一并按本文件处理，不属于看板娘 |
| `packages/nb-site-web/src/assets/` 里的 NeuroBook 标志与图标 | 官方站用的标志（同目录的 Google、GitHub 标志归各自的所有者） |

这些素材被复制到仓库别处的副本（例如 Lab 草稿里的头像与表情）同样适用本文件。

## 名称与标志可以怎样用

- 可以：如实地提到 NeuroBook，例如“适用于 NeuroBook 的插件”“基于 NeuroBook 修改”，或在文章、评测、教程里介绍它；为此展示未经改动的标志。
- 不可以：让人以为是官方出品或得到官方认可；分叉或修改后的版本继续叫 NeuroBook、使用它的标志或图标。

**分叉发布时**：发布修改版（含通过网络提供服务）之前，换掉名称，删掉或替换上表里的标志、图标、表情与看板娘素材。代码本身照 AGPL 使用。

## 看板娘的二创

欢迎为星璃画同人图、写同人文、做表情、视频、Cosplay 等非商业的二次创作，不需要单独来问，只要：

1. 注明角色出自 NeuroBook（例如“星璃 · Lyra，NeuroBook 的看板娘”）；
2. 不用于商业：不出售，不做付费内容或周边，不用于广告、商业产品或商业服务；
3. 不冒充官方，不让人误以为是官方作品；
4. 不用于违法、仇恨、色情或明显损害角色形象的内容；
5. 不把仓库里的原图原样或稍加改动后单独再分发，也不把它们打包进别的软件、模型或素材包。

想要商业使用、授权周边或别的用途，写信到 notnotype@gmail.com。
