---
标签: [state:inject]
---

# ChannelsPanel

渠道与同步面板：展示 RSS 订阅源、B 站（WBI 页内二维码扫码登录与推荐/动态流配置）、X (Twitter) 静默 GraphQL（安全凭据录入与 For You / Following 配置）与 QQ 监听群的状态、逐个探针结果、全链路探针与立即同步。敏感凭据与真实群号绝不回显。

## 数据

```ts
interface Props {
    /** 还没读回来时为 null。 */
    snapshot: ChannelsSnapshot | null;
    /** 渠道列表没取到的原因，空串表示没有失败。 */
    failure: string;
    probes: Readonly<Record<string, ProbeState>>;
    syncing: boolean;
    now: number;
    requestBilibiliQr?: () => Promise<BilibiliQrCodeView>;
    pollBilibiliQr?: (qrcodeKey: string) => Promise<BilibiliQrPollView>;
}
type Emits = {
    probe: [];
    sync: [];
    close: [];
    retry: [];
    bilibiliConfig: [patch: BilibiliConfigPatch];
    bilibiliProbe: [];
    bilibiliCollect: [];
    bilibiliLogout: [];
    xSaveCredentials: [input: XCredentialsInput];
    xConfig: [patch: XConfigPatch];
    xProbe: [];
    xCollect: [];
    xClear: [];
};
```

slots：无；expose：无；attrs：透传至根 `<section>`。根元素带 `data-cosmos-channels`；探针结果带 `data-cosmos-probe="<id>"` 与 `data-phase`；取列表失败带 `data-cosmos-channels-failed`。

## 隐藏通道理由

`state:inject`：读翻译端口。
