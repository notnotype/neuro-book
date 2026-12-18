---
标签: [state:inject]
---

# CosmosNavRail

左侧导航浮岛（20px 四角真圆角，`overflow: hidden`）：支持「今日头版导航」与「设置子导航」两种形态原地切换。

- **主界面导航形态**：品牌徽标、原地锚定的展开/收起切换按钮、频道切换列表（带松烟绿垂直滑动柔胶囊，零左边框）、左下角清晰显眼的「设置」入口按钮（收起态悬停显示完整 Tooltip，展开态显示主标题与副标题）及开箱快捷入口。宽度由外层分栏决定（收起 56px 锁定不可拖拽，展开 228px 且可在 196–320px 间拖拽）；所有图标固定在 36px 左轴线，展开与收起时切换按钮 0px 零跳位。
- **设置子导航形态**：顶部固定「← 返回今日头版」胶囊返回键，下方标题与就绪状态胶囊，8 个设置分组（渠道与数据源、网络与代理、模型与加密密钥、值守与邮件告警、外观与字体排版、记忆文档与画像、推荐与兴趣权重、数据与维护）配垂直滑动柔和纸墨胶囊指示激活项（零 `border-left`），底部附本机密钥库状态卡与跟随系统/昼间/夜间外观快捷切换条。

## 数据

```ts
interface Props {
    mode: WorkbenchViewMode;
    expanded: boolean;
    channel: Channel;
    counts: Readonly<Record<Channel, number>>;
    channelDegraded?: boolean;
    settingsSection: SettingsSection;
    appearance: CosmosAppearance;
    appearanceMode?: CosmosAppearanceMode;
    settingsSummary: {
        readonly readyCount: number;
        readonly totalCount: number;
        readonly channelsSub: string;
        readonly networkSub: string;
        readonly modelsSub: string;
        readonly watchdogSub: string;
        readonly appearanceSub: string;
        readonly recommendationSub: string;
        readonly maintenanceSub: string;
    };
}
type Emits = {
    toggle: [];
    select: [channel: Channel];
    openSettings: [];
    closeSettings: [];
    selectSettingsSection: [section: SettingsSection];
    setAppearance: [appearance: CosmosAppearance];
    setAppearanceMode: [mode: CosmosAppearanceMode];
    onboarding: [];
};
```

slots：无；expose：无；attrs：透传至根 `<nav>`。根元素带 `data-cosmos-rail`、`data-mode` 与 `data-expanded`；设置入口带 `data-cosmos-open-settings`；设置模式返回键带 `data-cosmos-settings-back`；设置分组按钮带 `data-cosmos-settings-nav="<section>"`。

## 隐藏通道理由

`state:inject`：读翻译端口。
