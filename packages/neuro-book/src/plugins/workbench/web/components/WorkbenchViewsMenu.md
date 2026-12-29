---
标签: [state:local]
别名: ["更多视图", "右栏更多菜单"]
验证入口: WorkbenchAuxiliaryHeader
---

# WorkbenchViewsMenu

右栏第一层区域切换栏的“更多”浮层（[`ui/workbench-layout.md`](../../../../../../../docs/specs/ui/workbench-layout.md) 输出 50 的“右栏的顶头”）：当右栏有 3 个及以上容器时，收纳基础两席之外的工具容器，一个一行（已钉到第一层的仍列在其中以便取消钉选）。只发事件，切换、钉选与菜单由宿主做。

## 布局

宽 264px、最高 372px，左边对着“更多”，不越出顶头的左右边。最上面是筛选框，下面分“内置工具”“扩展插件”两组，空的组不画。一行 42px：图标、名字与第二行（状况或插件 id）、行尾菜单、钉。行尾两枚按钮平时看不见、位置一直留着，悬停、键盘聚焦时出现，触摸屏上一直在；钉着的那枚一直在。等用户处理的在名字后画提醒点，只有新消息的画浅一档的点。

## 交互

- 点一行发 `select` 并关掉；点钉发 `pin`，浮层留着。
- 右键一行、点行尾菜单按钮发 `context-menu`。这一行的菜单开着时（`menuOpen`）浮层不因为外面的点击与 Escape 关掉。
- 打开时焦点在筛选框，关掉后回到“更多”。上下方向键在筛选框与各行之间走，左右在一行的按钮之间走，Home、End 到首尾；筛选框里回车选第一个。
- 筛选比对名字、第二行与悬停文字，不分大小写；没有匹配时给“清除筛选”。再打开时筛选是空的。

## 数据

```ts
defineProps<{
    open: boolean;
    /** “更多”按钮。 */
    anchor: HTMLElement | null;
    /** 顶头：浮层不越出它的左右边。 */
    boundary: HTMLElement | null;
    entries: ReadonlyArray<AuxiliaryHeaderEntry>;
    labels: {…};
    menuOpen?: boolean;
}>();

defineEmits<{
    (event: "update:open", open: boolean): void;
    (event: "select", id: string): void;
    (event: "pin", id: string, on: boolean): void;
    (event: "context-menu", id: string, at: {readonly x: number; readonly y: number}): void;
}>();
```

标记：`data-auxiliary-menu`、`data-auxiliary-search`、`data-view-group`（`builtin`、`plugins`）、`data-view-row-frame`、`data-view-row`、`data-view-menu`、`data-view-pin`、`data-view-waiting`、`data-view-unread`。

## 状态

筛选的文字。浮层的出现与消失由 nb-ui 的 `Popover` 过渡，行尾按钮用 `--motion-fast` 淡入。
