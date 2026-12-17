---
标签: ["state:local", "state:shared-read", "io:read"]
---

# CosmosShellHost

工作台根壳的响应式宿主包装，订阅 `cosmos.workbench-shell` 浏览器插件维护的响应式状态（Watchdog 值守快照、信息流条目、已注册首页布局、昼/夜外观与 RPC 连接态），将其通过明面 props 传给 `CosmosWorkbenchShell`。

## 布局

- 直接透明承载 `CosmosWorkbenchShell`，自身不增加额外视觉层级；在桌面与 `390×844` 下的响应式行为完全由内层工作台壳层决定。

## 交互

- 响应 `toggleAppearance` 与 `changeMode` 事件并委托给宿主控制器。

## 数据

```ts
export interface Props {
    controller: CosmosShellController;
}
```

- **emits / slots / expose / attrs**：无 emits，无 slots，无 expose，不透传额外 attrs。

## 状态

- 跟随宿主控制器响应式更新。

## 不支持

- 不直接访问浏览器本地存储，不绕过控制器发网络请求。

## 隐藏通道理由

- `state:shared-read` 与 `io:read`：作为工作台领域唯一根宿主组件，消费插件注入的 `CosmosShellController` 响应式快照并触发模式重拉。
