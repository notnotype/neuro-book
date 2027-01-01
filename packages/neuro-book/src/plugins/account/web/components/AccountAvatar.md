---
标签: [state:local, state:inject]
别名: ["账号头像", "Account Avatar"]
---

# AccountAvatar

书架右上角、工作台场景模式最底细栏左端与 IDE 模式活动栏底部（及隐藏活动栏时的标题栏最右）的账号头像：一枚圆形按钮，点开一块贴着它的浮层，里面是 [`AccountPanel`](AccountPanel.md)。未登录是人形图标，已登录是显示名首字的强调色圆块，登录过期是灰色首字加一个警示色小点。

## 布局

- `header`（缺省，书架右上角）：圆形按钮 30×30，紧挨在齿轮按钮右边；浮层向下展开、右对齐，间距 6px。
- `titlebar`（IDE 模式隐藏活动栏时的标题栏最右）：圆形按钮 28×28，与标题栏同排 28px 控件等高齐平，紧挨在齿轮按钮右边；浮层向下展开、右对齐，间距 8px。
- `rail`（工作台 IDE 模式活动栏底部）：圆形按钮 28×28，居中落进活动栏 32px 格位，挂 `data-rail-item` 接入侧轨方向键漫游；浮层向右侧展开、底对齐，间距 10px，避免在左下角被裁切。
- `bottom-bar`（工作台场景模式最底细栏左端）：圆形按钮 24×24，与细栏 24px 控件等高齐平；浮层向上展开、左对齐，间距 8px。
- 浮层宽 18rem 且不超过视口宽的 92%。警示色小点外圈色取 `--account-avatar-cutout`（缺省 `--bg-main`），由所在表面给出底色以利明暗双态清晰切边。

## 交互

点击或回车、空格开合浮层；Esc 或点外面关闭，Esc 关闭后焦点回到按钮。按钮的可访问名称随状态：未登录“登录 NeuroBook”、已登录“账号：<显示名>”、已过期“登录已过期”。登录、取消、退出只是把事件交给宿主，浮层不自己关。

## 数据

```ts
type AccountAvatarPlacement = "header" | "titlebar" | "rail" | "bottom-bar";
type Props = {
    view: AccountView;                      // 账号窗口服务的视图，受控
    placement?: AccountAvatarPlacement;     // 所在位置，缺省 "header"
};
type Emits = {(event: "login"): void; (event: "cancel"): void; (event: "logout"): void};
```

没有插槽、没有 expose，attrs 不透传。

## 状态

浮层的开合用 `Popover` 自带的入退场；按钮的底色、描边与文字颜色随悬停与状态用 `--motion-fast`（`--ease-layout`）过渡，减弱动效时取消过渡。

## 隐藏通道理由

- `state:inject`：经 `useAccountText()` 取翻译端口，同 `AccountPanel`。
- 浮层经 `Popover` 渲染到组件树之外，端口与位置由 `Popover` 负责。
