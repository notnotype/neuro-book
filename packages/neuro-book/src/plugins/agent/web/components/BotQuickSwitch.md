---
标签: [state:local]
标题: 高频 Bot 小头像快切条
别名: ["高频搭子快切", "Bot quick switch"]
---

# BotQuickSwitch

对话视图自己内容头内的高频 Bot 小头像一键快切条（严格位于第二层对话头内，不进入右栏第一层壳层工具切换栏）：展示最多 3–4 位高频/最近活跃的搭子 24×24px 圆角方小头像（6px 圆角），当前对话 Bot 呈温润微抬高亮，其他 Bot 有「等你处理」时角标亮一颗极克制的提示点；点任意小头像一步切到该 Bot 主聊天，无需每次展开完整三层名单。

## 布局

- 无灰底槽，横向紧排 28×28px 轻热区按钮，内嵌 24×24px、6px 圆角方头像（取不到图时画首字）。
- 两种组合方式：
  - `includeCurrent: true`（缺省）：快切条自身展示最多 3–4 位高频 Bot，当前 Bot 呈宣纸微抬高亮（`--surface-elevated` + 轻描边 + 轻阴影）。
  - `includeCurrent: false`：紧挨已有当前 Bot 头像的名牌按钮排布，不重复画当前 Bot，只列其余 2–3 位高频搭子（与当前名牌合计仍为 3–4 位）。
- 窄栏自动收起：监测所在面板头（`[data-panel-head]`、`[data-agent-head]`、`[data-quick-switch-host]`）宽度；窄于 380px（`collapseAt`）时自动收起快切条，此刻的名额经 `update:limit` 通知宿主（0 是收起），仅留当前名牌与未读点，不挤压 `+` / `⋯` 或导致换行；380–519px 最多露 3 位（含当前），`≥ 520px` 最多露 4 位。

## 交互

- 点任意小头像发出 `select(key)`，由宿主直接切至该 Bot 主聊天（完整保留原聊天草稿与滚动位）。
- 悬停小头像经 `Tooltip` 显示搭子名字与当前直白状态（如“阿砚 · 等你批准改稿”）。
- 支持键盘左右方向键、Home、End 在快切按钮间移动焦点。

## 数据

```ts
interface QuickSwitchContact {
    key: string;
    name: string;
    avatar?: string;
    activity: "idle" | "running" | "waiting";
    unread: number | null;
    othersUnread?: boolean;
    status?: {kind: "waiting" | "running"; text: string} | null;
}

type Props = {
    /** 已按高频/最近活跃次序排好的联系人列表；必填。 */
    contacts: readonly QuickSwitchContact[];
    /** 当前正在聊的 Bot key；必填，可为 null。 */
    currentKey: string | null;
    /** 最多露几位（含当前 Bot 计入总量）；缺省 4。 */
    maxVisible?: number;
    /** 是否把当前 Bot 一并画进快切条内；缺省 true。 */
    includeCurrent?: boolean;
    /** 容器窄于此值（px）时自动收起；缺省 380。 */
    collapseAt?: number;
    /** Teleport 迁入的工作台头槽位，用于在跨布局迁移时即时重绑宽度观察者。 */
    hostEl?: HTMLElement | null;
    /** 显式给定容器宽（px，便于测试或宿主已知宽度时覆盖测量）；不给时观察宿主头宽。 */
    containerWidth?: number | null;
    /** 无障碍分组名；必填。 */
    label: string;
};

type Emits = {
    (event: "select", key: string): void;
    /** 此刻最多露几位（含当前 Bot），0 是收起。 */
    (event: "update:limit", limit: number): void;
};
```

没有 slots、expose；attrs 落在根节点。可观察属性：根 `[data-bot-quick-switch]`，按钮 `[data-quick-switch-contact="<key>"]`，当前项 `aria-current="true"`，待处理角标 `[data-quick-switch-waiting]`，未读点 `[data-quick-switch-unread]`。

## 状态

- 仅 0 或 1 位搭子时不渲染。
- 其他 Bot 有「等你处理」时在头像右上角显示 6px 暖橙提示点（带纸面切口描边）；无待处理但有未读时显示 5px 柔和强调色小点。
- 背景、边框、位移与阴影按 `--motion-fast` / `--ease-layout` 过渡；减弱动效时关闭过渡与位移。

## 不支持

- 不替代完整三层名单（Bot / 主副聊天 / 派出会话）、搜索或置顶菜单；那些仍在点击当前名牌展开的名单里。

## 隐藏通道理由

- `state:local`：宿主头宽度测量、坏图降级表与收起态状态。
