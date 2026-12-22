# 变更记录

`@notnotype/nb-form` 每个版本里使用方看得到的变化，写给直接用这个包的人。怎么写见[发布手册的“写变更记录”](../../docs/standards/releasing.md#写变更记录)。变更记录不进 npm 包。

## [Unreleased]

## [0.5.0] - 2026-12-23

### 改动

- 升级对 `@notnotype/nb-ui` 的依赖范围至 `^0.6.0`。

### 修复

- 数字框放在按内容定宽的容器里时保持 120px 的自然宽度；以前会按输入框自己的缺省宽度撑开。

## [0.4.0] - 2026-12-15

### 改动

- 与 `@notnotype/nb-ui` 0.5 配套：对 nb-ui 的 peer 依赖升到 `^0.5.0`，用 Vue 渲染层的宿主要一起升 nb-ui。nb-form 自己没有用到 0.5 里改名或删掉的 `Dialog`、`Splitter`、`Drawer` 等组件，核心与 Vue 层的接口不变；升级时只需按 nb-ui 的[0.5 迁移说明](../nb-ui/docs/migration-0.5.md)检查宿主自己的代码。
