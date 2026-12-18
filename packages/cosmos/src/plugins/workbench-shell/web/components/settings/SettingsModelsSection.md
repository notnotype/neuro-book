---
标签: [state:local, state:inject]
---

# SettingsModelsSection

设置中心「模型与加密密钥」分组视图：左卡配置默认模型连接（Base URL、Model ID、免密钥开关与常用快捷预设），右卡安全录入或清除加密 API Key（仅显示是否已加密配置，提交后立即清空输入，永不回显明文）。

## 数据

```ts
interface Props {
    workbench: Workbench;
}
```

slots：无；expose：无；attrs：透传至根 `<section>`。根元素带 `data-cosmos-settings-section="models"`。

## 状态与动效

- 按钮与胶囊通过 `--motion-fast` 与 `--ease-layout` 过渡底色和边框；提交中禁用重复点击。
- 模型连接未配置、已配置含密钥与免密钥三种状态均以状态胶囊明确标识。

## 隐藏通道理由

- `state:local`：表单草稿与提交状态仅属本视图，API Key 提交成功后立即清零。
- `state:inject`：读翻译端口。
