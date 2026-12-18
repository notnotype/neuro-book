---
标签: [state:local, state:inject, env:timer]
---

# BilibiliChannelCard

B 站（WBI）渠道配置卡片：展示登录态（昵称与脱敏 UID）、页内二维码扫码登录（无后台浏览器弹窗、自动轮询扫码状态）、首页推荐 / 关注动态 / AI 视频导读开关，以及探测、立即采集与退出登录动作。

## 数据

```ts
interface Props {
    status: BilibiliStatusView;
    probe?: ProbeState;
    now: number;
    requestQr: () => Promise<BilibiliQrCodeView>;
    pollQr: (qrcodeKey: string) => Promise<BilibiliQrPollView>;
}
type Emits = {
    updateConfig: [patch: BilibiliConfigPatch];
    probe: [];
    collect: [];
    logout: [];
};
```

slots：无；expose：无；attrs：透传至根 `<article>`。根元素带 `data-cosmos-channel-bilibili`；二维码图片带 `data-cosmos-bilibili-qr`。

## 状态

- 未登录：展示「未登录」标签与「生成扫码二维码」按钮；生成后在卡内渲染 SVG 二维码与轮询状态（等待扫码 / 已扫码待确认 / 已过期 / 登录成功）。
- 已登录：展示昵称或脱敏 UID、各采集流上次拉取时间与条目数、探测结果胶囊与操作按钮。
- 动效：状态胶囊与按钮沿用 nb-ui 令牌过渡（`--motion-base`）；二维码出现无夸张入场动画。

## 不支持

不直接持有或显示 `SESSDATA` / `bili_jct` / 真实 UID。

## 隐藏通道理由

- `state:local`：二维码图像、轮询提示文案与采集/扫码忙态只属于本次面板打开。
- `state:inject`：读取工作台翻译端口。
- `env:timer`：二维码显示期间每 2 秒轮询一次扫码确认状态，确认、过期、登出或组件卸载时立即清理定时器。
