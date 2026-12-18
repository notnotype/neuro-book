---
标签: [state:inject]
---

# SettingsWorkspace

主浮岛全幅设置工作区容器：在右侧 `22px` 主大浮岛内居中铺展（`max-width: 960px`），零顶/底硬横线、零遮罩弹窗。顶部展示当前分组衬线标题、一句简介与全局状态胶囊，主体按 `workbench.settingsSection` 原地切换「渠道与数据源」「网络与代理」「模型与加密密钥」「值守与邮件告警」「外观与排版」「记忆与画像」「推荐与兴趣权重」「数据与维护」八个分组视图。

## 数据

```ts
interface Props {
    workbench: Workbench;
    now: number;
}
type Emits = {
    openVocab: [event: Event];
    openOnboarding: [];
};
```

slots：无；expose：无；attrs：透传至根 `<div>`。根元素带 `data-cosmos-settings-workspace`。

## 状态与动效

- 分组切换在主浮岛内部无遮罩原地切换，滚动位置由父级主浮岛滚动容器管理。

## 隐藏通道理由

- `state:inject`：读翻译端口。
