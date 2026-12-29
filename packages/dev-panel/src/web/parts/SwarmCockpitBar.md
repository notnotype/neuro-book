---
标签: []
---

# SwarmCockpitBar

蜂群实时总控面板的全局驾驶舱顶栏与核心指标条：显示 Run 生命周期状态、数据源（隔离账本 / 只读待命配置）、轮询健康灯与最后同步时间、全局暂停/恢复与新增需求入口，以及并行席位、256 三池预算（含历史借记与独立审计）、宿主机遥测 + Gate B 租约和渠道额度水位四栏指标。

## 布局

两段垂直排布：上段为标题、状态标、轮询健康状态与快捷控制按钮（390px 窄屏自动换行，不横向溢出）；下段为一块无套娃的单表面四列指标带（宽屏四列由发丝竖线分隔，中屏两列，窄屏一列）。断线或陈旧时，状态条原地呈现提示文本，不插拔文档流推动下方布局。

## 交互

- 点返回链接回所属 Work 页（普通左键发 `navigate`）。
- 点“刷新”立即重拉状态；点“暂停调度 / 恢复调度”发全局控制意图；点“新增需求”打开插单表单。
- 断线或未配置隔离工作区时禁用写控制按钮，并说明停用原因。

## 数据

```ts
import type {SwarmApiStateData} from "../host/swarm.js";

interface SwarmCockpitBarProps {
    data: SwarmApiStateData;
    pollStatus: "live" | "polling" | "paused_hidden" | "stale" | "error";
    lastSyncedAt: string | null;
    pollError: string | null;
    busyIntent: string | null;
}

interface SwarmCockpitBarEmits {
    (event: "navigate", href: string): void;
    (event: "refresh"): void;
    (event: "toggle-pause"): void;
    (event: "open-inject"): void;
}
```

无插槽与 expose；attrs 落到根节点。

## 状态

- 轮询中：刷新图标旋转；按钮外框不变。
- 断线/陈旧：健康灯转告警/危险色，保留上一份指标数据，控制按钮禁用并在同行交代原因。
- 颜色与边框过渡使用 `--motion-fast` 与 `--ease-layout`，不使用 `transition-all`。

## 不支持

- 不直接发网络请求或操作轮询计时器；状态与动作全部经 props/emits 由宿主页面驱动。
