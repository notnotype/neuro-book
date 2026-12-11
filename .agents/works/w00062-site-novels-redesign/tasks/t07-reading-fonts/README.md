---
schema: nbook.task/v2
taskId: t07-reading-fonts
status: done
updated: 2026-12-10
---

# 内置中文阅读字体：思源宋体与霞鹜文楷

## 目标与范围

两款字体随 NeuroBook 桌面端与小说站内置，阅读设置的字体项变成宋体、楷体、黑体三选；核对许可、切片、桌面随包、站点按需加载

合同：[小说站 Spec](../../../../../docs/specs/site/novels.md) 输出 14d（字体三选与加载行为）；计划见 [plan.md](plan.md)。

## 当前状态

2026-12-10 完成并合入 master（cd353cd29）。

- 阅读字体三选：宋体（思源宋体 400 与 700）、楷体（霞鹜文楷屏幕阅读 GB 版，只有常规字重）、黑体（系统界面字体）；旧存档的 `serif` 与 `sans` 仍有效，缺省宋体。
- 字体样式表 `nb-reader/fonts.css` 只由阅读页动态引入，入口闭包 gzip 83.10 KB（上限 90 KB 没动）；样式表单独成块，字体片按 `unicode-range` 切好，只下载当前页用到的字所在的片。真实 Chrome 读约 3700 字：宋体 27 片约 1.05 MB，楷体 22 片约 1.40 MB，没选的那款一片不下载（e2e 断言）。
- 加粗：宋体取真 700，楷体不合成粗体，只保留颜色差。
- 站点服务端对 `assets/` 本来就是长缓存，`.woff2` 类型够用，只补了测试断言。（当时写的“CSP 够用”不成立：构建把小于 4 KiB 的字片内联成 `data:` 地址，被 `font-src 'self'` 拦下，t08 修。）
- 桌面端应用里还没有阅读视图，没有要接入的地方；Lab 加了三个字体场景。
- 致谢：ACKNOWLEDGEMENTS.md 加了字体一节（名称、版本、OFL-1.1、来源）。
- 验证：nb-reader vitest 108 通过，站点前端 vitest 134 通过，`tests/build.test.ts`、站点服务端 `web.test.ts`、governance 与 docs 检查通过；阅读器与壳层 e2e 在负载约 55 时跑过，偶发的两条超时单独重跑通过。

## 已知限制

- 站点产物里多约 196 个用不到的 `.woff`（约 8.1 MB），因为上游 CSS 同时写了 woff2 与 woff；浏览器不会请求。要去掉得写一个 CSS 转换插件，没做。
- 楷体包没有独立的许可文件，OFL 文本只在上游 CSS 头注释里，构建时被压缩掉；站点上没有随字体放一份 OFL 全文。
- 宋体与楷体共用一个 `fonts.css`，样式表约 180 KB（gzip）；按偏好只加载选中那款需要让阅读器自己按偏好引入，改动了“宿主引入”的约定，没做。

## 下一步

无；t05 的编辑器原型在 Gemini 画稿中。

2026-12-11 补记：本 Task 的 coder 报过 `neuro-book` 包 `fixtures/nb-agent-ui/*.scenes.ts` 有类型错误。先在主工作区跑 `typecheck` 退出码 0，误判为复现不了（多半是增量缓存没重查，推断）；从干净缓存重跑为 111 个错误，属实。原因是 Lab 的场景输入类型把递归的 `JsonValue` 展开到深度上限成了 `never`，已在 `lab-subject.ts` 修好，清掉缓存后 `typecheck` 退出码 0。
