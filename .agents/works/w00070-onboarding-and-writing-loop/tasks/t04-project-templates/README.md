---
schema: nbook.task/v2
taskId: t04-project-templates
status: active
updated: 2026-12-17
---

# 作品模板系统与仪式感开书引导（支持插件扩展题材模板与示例书）

## 目标与范围

设计并实现可扩展的 projects.templates 贡献点（支持玄幻/仙侠/奇幻/都市/空白/示例书/未来 RP 等由内置或第三方插件提供）与高仪式感开书引导流程。

合同：[`runtime.projects`](../../../../../docs/specs/runtime/projects.md) 输出 14（新建加模板阶段）与新增输出 30 到 34；实施计划见 [`plan.md`](plan.md)。

## 当前状态

2026-12-18 后端底座已实现并提交在分支 `feat/w00070-t04-project-templates`（提交 de74755d8、741487e38、d95a2df6f，未合入 master、未 push）：
- 贡献点 `projects.templates`（仅声明）与 `projects.template-sections`（命名初始化段）；内置 blank、xianxia、fantasy、urban、sample-xingxia 五个模板。
- 新建作品在身份文件之后、登记之前初始化，失败整目录递归删除（`template-failed`）；远程合同 `nbook.projects/projects` 升到版本 6（`templates`、`create` 的 `template`）。
- canon 的服务端入口提供 `nbook.canon.world` 与 `nbook.canon.sample-xingxia` 两段；Spec 已改在该分支（`docs/specs/runtime/projects.md`）。
- 未做：选模板的界面（等 R2 视觉原型确认）。

## 开发者追认的取舍

2026-12-18 开发者（经协调者 item 38）追认五项，按下列写法合入 master：
1. 模板初始化失败时递归删除整个作品目录（目录是本次排他新建的；登记之后绝不走这条删除），放宽了“只删空目录”的旧规则。
2. 星瑕示例书生成器仍在 `server/dev/xingxia.ts`，由 canon 的 `sample-xingxia` 段动态导入，数据 JSON 静态导入以便打进发布产物；不搬进 canon 插件。
3. 账号的 `issuer` 与 `clientId` 做成用户层设置（可覆盖以切测试站），不写成构建常量。
4. OIDC 回调后现在 302 到 `/`；桌面壳里改成轻量“登录完成”页留待前端实装时顺手补上。
5. Agent 工具 `project_create` 不接受模板（保持输出 26 的“同一套规则”）。

## 下一步

1. 开书引导界面按 R2 原型确认后接 `templates()` 与 `create({template})`，起始场景 `initialScene` 由界面落实。
2. 待开发者确认的取舍见 plan.md“不做与风险”与交付汇报：初始化失败时递归删除作品目录；示例书生成器仍在 `server/dev/xingxia.ts`（由 canon 动态导入，未搬进 canon 插件）。
