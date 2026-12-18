---
标签: [state:local, state:inject]
---

# SettingsProfileSection

设置中心「偏好画像与外观」分组视图：左卡直连本机 `memory/PROFILE.md` 在线编辑器（支持保存、重新载入、冲突提示与已同步关注领域标签）；右卡提供每日背单词微应用入口、重跑两阶段开箱引导入口，以及温润纸墨（浅色）与深夜暗房（暗色）双色卡即时切换。

## 数据

```ts
interface Props {
    workbench: Workbench;
}
type Emits = {
    openVocab: [event: Event];
    openOnboarding: [];
};
```

slots：无；expose：无；attrs：透传至根 `<section>`。根元素带 `data-cosmos-settings-section="profile"`。

## 状态与动效

- 主题色卡边框与底色使用 `--motion-fast` 与 `--ease-layout` 过渡；`PROFILE.md` 读取中、失败、已修改、冲突状态均有内联提示。

## 隐藏通道理由

- `state:local`：只持有读取失败提示等本地临时视图状态。
- `state:inject`：读翻译端口。
