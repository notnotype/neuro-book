---
标签: [state:local, state:inject]
别名: ["账号头像", "Account Avatar"]
---

# AccountAvatar

书架右上角的账号头像：一枚 30 像素的圆形按钮，点开一块贴着它的浮层，里面是 [`AccountPanel`](AccountPanel.md)。未登录是人形图标，已登录是显示名首字的强调色圆块，登录过期是灰色首字加一个警示色小点。

## 布局

圆形按钮 30×30，紧挨在齿轮按钮右边；浮层向下展开、右对齐，宽 18rem 且不超过视口宽的 92%。

## 交互

点击或回车、空格开合浮层；Esc 或点外面关闭，Esc 关闭后焦点回到按钮。按钮的可访问名称随状态：未登录“登录 NeuroBook”、已登录“账号：<显示名>”、已过期“登录已过期”。登录、取消、退出只是把事件交给宿主，浮层不自己关。

## 数据

```ts
type Props = {view: AccountView};   // 账号窗口服务的视图，受控
type Emits = {(event: "login"): void; (event: "cancel"): void; (event: "logout"): void};
```

没有插槽、没有 expose，attrs 不透传。

## 状态

浮层的开合用 `Popover` 自带的入退场；按钮的底色与文字颜色随状态用 `--motion-fast` 过渡。

## 隐藏通道理由

- `state:inject`：经 `useAccountText()` 取翻译端口，同 `AccountPanel`。
- 浮层经 `Popover` 渲染到组件树之外，端口与位置由 `Popover` 负责。
