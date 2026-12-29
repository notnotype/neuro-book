---
标签: [state:local, state:inject]
别名: ["接上模型面板", "Connect Panel"]
---

# ConnectPanel

还没有模型时放在对话右边栏里的“接上模型”面板（[`models/connect.md`](../../../../../../../../docs/specs/models/connect.md)）：选一家、贴密钥、真的连一次、确认替用户选好的模型，不用打开设置窗口。它由 `nbook.models` 的浏览器入口经窗口服务 `connectPanelKey` 交给对话的宿主，宿主只挂组件、听 `leave`；接好了没有由宿主看模型快照，面板不另发事件。设置窗口的 [`ProvidersPage`](../ProvidersPage.md) 也用它接上一家，放在一张卡片里（`inline`）。

## 布局与交互

- 头高 56：返回按钮、这一页的标题；选一家页右侧另有“模型是什么？”。填密钥页的标题带这家的图标，选模型页的标题前是一个对勾。
- 下面是各页（选一家、问答、别的接法、外部 Agent、填密钥、选模型、全部模型），整页滚动，滚动条是叠加的。
- 返回与 Esc：问答与别的接法回到选一家，外部 Agent 回到别的接法，填密钥回到来的那一页，选模型回到填密钥，全部模型回到选模型；在选一家上返回发 `leave`。输入法组字、菜单开着时 Esc 不算。返回会让在途的连接作废。
- 换页后焦点：填密钥页在第一个空着的输入框，别的页在页上第一个控件，没有时在返回按钮；滚到顶。
- 宽度跟宿主，最窄 320 不横向滚动。
- `inline`：高度随内容，自己不滚；标题是 `h4`，选一家页写“再添加一家”（能离开时）或“先添加一家服务商”，头上没有返回，用“暂不添加”（`data-connect-leave`）离开。
- `leavable` 为假（一家都还没有、宿主没有别的可看）：选一家页没有离开的出口，Esc 留给外面。

## 状态

- 换页：新页前进时从右 16 像素滑入并淡入，返回时从左，时长 `--motion-move`、缓动 `--ease-layout`；减弱动效时只淡入。旧页不做退场动画，直接换掉（同一处的内容换页，退场动画会和新页叠在一起）。
- 页面内的折叠区（失败说明、“更多”）用行高从 0 到内容高的过渡，时长与缓动同上。
- 根上的 `data-connect-page`、`data-connect-phase`（`idle`、`connecting`、`listed`、`checking`）、`data-connect-failure` 给测试与宿主看。

## 数据

```ts
defineProps<{
    panel: ConnectPanelState;    // 面板状态（panel-state.ts）；对话旁的那份由入口绑上，宿主不传
    inline?: boolean;            // 放进别的页面里，缺省 false
    leavable?: boolean;          // 选一家页上能不能离开，缺省 true
    chatgpt?: {readonly added: boolean} | null; // “ChatGPT 账号”一行：宿主接得住 sign-in 时给，added 是已经添加过；缺省 null，那一行停用
    external?: ExternalAgentConnect | null; // 本机外部 Agent 的状态与动作；缺省 null，“别的接法”里没有这一组
    openSettings?: () => void;   // 打开设置里的“服务商与模型”；给了时填密钥页有“去设置里配”，inline 时不画
}>();
defineEmits<{
    (e: "leave"): void;          // 在选一家上返回
    (e: "sign-in"): void;        // 点了“ChatGPT 账号”；登录不在面板里做，设置页添加或打开那一家
}>();
```

## 隐藏通道理由

- `state:local`：滚动容器与子页的引用（焦点用）。
- `state:inject`：文字经宿主注入的翻译端口取。
