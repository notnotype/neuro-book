---
标签: [state:inject]
---

# SettingsMaintenanceSection

设置中心「数据与维护」分组视图：展示本机数据目录路径、SQLite 数据库体积与条目计数、媒体/图片缓存磁盘体积与条目数；支持一键清理过期或全部图片缓存（展示释放体积与清理文件数）、一键触发全渠道立即同步并展示近期渠道同步历史与脱敏错误摘要，以及一键导出 `memory/` 记忆文档备份（JSON 或汇总 Markdown）。

## 数据

```ts
interface Props {
    workbench: Workbench;
    now: number;
}
```

emits：无；slots：无；expose：无；attrs：透传至根 `<section>`。根元素带 `data-cosmos-settings-section="maintenance"`。

## 状态与动效

- 刷新、清理与全渠道同步均在按钮内联显示加载状态；清理完成后即时回显释放字节数与删除文件数。

## 隐藏通道理由

- `state:inject`：读翻译端口。
