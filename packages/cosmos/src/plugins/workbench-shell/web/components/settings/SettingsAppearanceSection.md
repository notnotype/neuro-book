---
标签: [state:local, state:inject]
---

# SettingsAppearanceSection

设置中心「外观与字体排版」分组视图：集中管理明暗策略（跟随系统 / 昼间 / 夜间）、5 套精选昼夜纸墨主题（温润沙白、宣纸暖羊皮、冷雾编辑室、暖黑胶暗房、深松墨夜）、动效偏好（标准 / 减少动效）、全局界面字号档位（标准 14px / 舒展 15px 推荐 / 宽松 16px）、4 组中英混排字体预设与本机自定义字体输入、即时排版预览条，以及精读正文字号/行高/版宽与画廊卡片密度。

## 数据

```ts
interface Props {
    workbench: Workbench;
}
```

emits：无；slots：无；expose：无；attrs：透传至根 `<section>`。根元素带 `data-cosmos-settings-section="appearance"`。

## 状态与动效

- 所有偏好变更即时应用至宿主 CSS 变量并通过 `workbench.updatePreferences` 持久化至 `cosmos.settings`；主题卡与分段胶囊采用 `--motion-fast` 过渡。

## 隐藏通道理由

- `state:local`：持有自定义本机字体输入框的本地编辑草稿。
- `state:inject`：读翻译端口。
