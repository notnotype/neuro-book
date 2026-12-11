---
schema: nbook.task/v2
taskId: t08-font-assets-cleanup
status: done
updated: 2026-12-11
---

# 字体遗留：去掉用不到的 woff，随站带 OFL 全文

## 目标与范围

清掉 t07 的两处遗留：产物里用不到的 `.woff`，以及站点没有随字体发 OFL 全文。

合同：[`site.novels`](../../../../../docs/specs/site/novels.md) 输出 14d 加了一句（字体同源提供、许可文件地址）。

## 当前状态

2026-12-11 完成，已快进合入本地 master（309835660、d0df13cb4）。

- 产物只发 woff2：上游思源宋体的样式表没有只含 woff2 的版本，在站点构建里用 PostCSS 插件删掉 woff 源。产物从约 30.9 MB 降到 22.8 MB，`.woff` 196 个（约 8.1 MB）归零。
- 站点根发 `/font-licenses.txt`。
- 顺带修一个线上缺陷：小于 4 KiB 的 9 个字片被内联成 `data:`，生产的内容安全策略拦下，一直加载不到；现在字体不内联。
- 验证：站点包类型检查、构建测试 8 条、`nb-site-server/src/web.test.ts` 29 条通过（主会话复跑）；`e2e/reader.e2e.ts` 17 条通过（coder 跑）。

## 下一步

无。部署后在生产上用真实 Chrome 核对字体请求与控制台。
