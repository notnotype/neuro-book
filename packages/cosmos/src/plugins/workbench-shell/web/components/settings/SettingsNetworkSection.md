---
标签: [state:local, state:inject]
---

# SettingsNetworkSection

设置中心「网络与代理」分组视图：配置全局出站代理（跟随环境变量/系统、自定义 HTTP/HTTPS/SOCKS5/SOCKS4 代理、强制直连）、加密存入 `SecretStore` 的代理账号密码（提交即清、永不回显明文）、服务端出口连通性与延迟一键测速，以及 B 站、X、RSS、媒体图片缓存四渠道的分流策略（跟随全局 / 独立代理 / 强制直连）与回环铁律保护提示。

## 数据

```ts
interface Props {
    workbench: Workbench;
}
```

emits：无；slots：无；expose：无；attrs：透传至根 `<section>`。根元素带 `data-cosmos-settings-section="network"`。

## 状态与动效

- 模式与策略切换采用纸墨分段胶囊过渡；测速结果即时显示连通状态、脱敏代理 origin 与往返耗时（ms）。

## 隐藏通道理由

- `state:local`：持有代理地址、协议与一次性密码输入草稿（提交瞬间清空密码字段）。
- `state:inject`：读翻译端口。
