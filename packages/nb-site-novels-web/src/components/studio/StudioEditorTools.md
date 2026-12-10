---
标签: [state:local, state:inject, env:global]
---

# StudioEditorTools

写作台编辑器的工具条与全部浮层的装配：持有控制器（`use-editor-tools.ts`），把它的状态接给 `StudioEditorToolbar` 与 `StudioEditorOverlays`。行为合同是 [`site.novels`](../../../../../docs/specs/site/novels.md) 输出 26b。工具条放在页面哪里、触控时怎样跟着软键盘，由外壳决定（它给 `touch` 与 `bottomReserve`），不在本组件。

## 布局

根 `<div data-studio-tools>` 里只有工具条；浮层（斜杠菜单、方言微条、注音微条、批注卡、链接卡）都由 nb-ui 传送到 `body`，不占版面。触控下工具条按钮 44 像素，浮层居中；桌面浮层贴着光标或选区。

## 交互

- 控制器挂在 `editor` 上：每次事务后重算工具条的状态、斜杠菜单与光标所在的方言块；`editor` 换了（切章重建）就撤掉旧实例上的监听与全部卡片，对新实例重挂；变成 `null` 时全部回到初值。
- 斜杠菜单：空段落行首打 `/` 或 `、` 弹出，只列站点能发布的块（段落、三级标题、无序与有序与任务列表、引用、提示块、双语对照、四种对齐、分隔线、代码块），没有图片、HTML 嵌入与表情。继续输入过滤；上下键移动、`Enter` 与 `Tab` 确认、`Esc` 收起；确认先删掉输入的 `/查询` 再插入块，撤销一步回到 `/查询`。
- 方言块微条：光标在提示块、双语对照或对齐块里时出现（改提示块类型与标题、双语译文、对齐值，或把它转回正文）；编辑器失焦但焦点在微条里时保持显示。
- 注音：选中文字或光标在注音里，点“更多”里的注音或点稿面里的注音文字打开微条，填读音应用，留空应用即移除。
- 私有批注卡：锁图标与“私有批注”标明只有作者自己看得见。选着字点批注按钮（或 `Ctrl/⌘+Alt+M`）新建，光标在批注里则改它的意见；点批注末尾的小符号或 `Ctrl/⌘` 点批注文字查看，同一处有几条时可上下翻；删除只去批注标记，被批注的文字留着。只读时只能看。
- 链接卡：选着字或光标在链接里点链接按钮（或 `Ctrl/⌘+K`）；只认 `http`、`https`、`mailto`，别的协议卡里提示且确认按钮禁用；地址通过但编辑器没有把链接写进文档时卡不关，显示“链接未能应用”，改地址后清除。
- 快捷键（编辑器内）：`Ctrl/⌘+B` 粗体、`I` 斜体、`Shift+S` 删除线、`E` 行内代码、`K` 链接卡、`Alt+M` 批注；`Ctrl/⌘+S` 与 `Ctrl/⌘+\` 属页面，不在这里。斜杠菜单与卡片开着时 `Esc` 先收它们。
- 点卡片以外的地方收起卡片（批注标记与批注按钮除外）。

## 数据

```ts
type StudioEditorToolsProps = {
    editor: Editor | null;          // StudioEditor 暴露的 editor
    scroller?: HTMLElement | null;  // 稿面滚动容器：浮层锚点夹进它的安全区，宽度上限跟它走；默认 null
    readonly?: boolean;             // 默认 false
    touch?: boolean;                // 默认 false
    bottomReserve?: number;         // 工具条与软键盘盖住稿面底部的像素，默认 0
};
type StudioEditorToolsExposed = {
    openSlashMenu(): void;                  // 没有键盘的 `/`：光标处打开斜杠块菜单
    closeAllCards(restoreFocus: boolean): void;
};
```

无 slots、无 emits。色板在挂载时按主题变量采样，主题切换后重采。

## 状态

- 只读：工具条全部禁用，不开斜杠菜单、方言微条、注音卡与链接卡；批注只能看，不能编辑与删除。
- 组字中：不刷新斜杠菜单与卡片，不弹方言微条。

## 不支持

选区浮动菜单；图片、表情与 HTML 嵌入的入口；自定义快捷键。

## 隐藏通道理由

- `state:local`：卡片与菜单的开合、草稿都由控制器与浮层自己持有，随编辑器事务重算。
- `state:inject`：经 `useNovelsText()` 取界面文案。
- `env:global`：在 `document` 上挂一个捕获阶段的 `pointerdown` 监听，用来在点到卡片以外时收起卡片；浮层在 `body` 下，没有共同的祖先可以挂；挂载时加、卸载时去；另用 `MutationObserver` 观察根元素的主题属性重采色板。
