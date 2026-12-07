---
schema: nbook.task/v2
taskId: t04-chinese-skill-names
status: active
updated: 2026-12-07
---

# Skill 名称允许中文（PR 272）

## 目标与范围

Skill 名称支持中文，在 PR 272 的基础上收窄。

开发者 2026-12-07 定：只放开汉字，字母与数字沿用现有规则（不放进全角数字等），并把同一个字的不同编码写法统一（Unicode 归一化）。

合同：`docs/specs/agent/skills.md` 的 `name` 字段规则。

## 当前状态

- 2026-12-07 完成：master 合并提交 cedc06487，PR 272 的原提交 f158f8955 保留在内，没有冲突；另一个提交按开发者的决定收窄。
- 名字只用小写英文字母、数字、统一汉字（`Unified_Ideograph`）与单个连字符，按字数限 64。
- “同一个字的不同编码写法统一”用拒收做到：统一汉字没有第二种编码写法，兼容汉字按名字不合规处理。不做自动归一化：归一化后的名字会和磁盘上的目录名对不上。
- 验证：`tsc`、`vue-tsc`（browser-test）、`docs:check` 通过；`backend/skills`、`skills`、`skill-menu`、`resources` 71 条全过。没跑 e2e：只改服务端的名字校验。
- 已知限制（原有，与英文名相同）：手打 `$名称` 时后面紧接着汉字会被读进名字里，要用空格或中文标点隔开，或写 `${名称}`；菜单插入的自带空格。

## 下一步

无。
