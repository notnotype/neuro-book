---
标签: [state:local, state:inject, env:timer]
---

# SettingsChannelsSection

设置中心「渠道与数据源」分组视图：顶部 4 平台切换大胶囊（B 站 WBI、X Twitter、QQ LLBot、RSS / RSSHub）带实时状态点，下方呈现当前平台的宽敞双栏或全幅配置舞台。进入 B 站舞台未登录时自动触发或一键生成本机离线 SVG 二维码并每 2 秒轮询扫码状态；X、QQ 与 RSS 的敏感凭据与真实群号提交即清且永不回显明文。

## 数据

```ts
interface Props {
    workbench: Workbench;
    now: number;
}
```

slots：无；expose：无；attrs：透传至根 `<section>`。根元素带 `data-cosmos-settings-section="channels"`；平台胶囊带 `data-cosmos-settings-platform="<platform>"`；各平台舞台带 `data-cosmos-settings-stage="<platform>"`。

## 状态与动效

- 平台切换胶囊与分段频率按钮使用 `--motion-fast` 与 `--ease-layout` 过渡底色、边框与阴影；减弱动效下无过渡。
- 渠道快照未到达时展示加载状态；获取失败时展示错误与重试按钮；各列表为空时提供内联创建表单。

## 隐藏通道理由

- `state:local`：表单输入草稿（URL、别名、凭据、二维码状态、试采回执）只属于当前设置页，提交后清空凭据输入。
- `state:inject`：读翻译端口。
- `env:timer`：B 站扫码登录期间每 2 秒轮询一次登录结果，登录确认、过期、切换平台或组件卸载时立即清理定时器。
