---
标签: [state:local, env:portal]
别名: ["编辑一拍窗口", "Beat Edit Window"]
---

# StoryBeatNetEdit

因果网图与章节编排共用的“编辑一拍”停靠窗口（`docs/specs/plot/beat-editor.md` 输出 5、6、8、13）。经 nb-ui `FloatingWindow` 传送到宿主预留的停靠区（画布右缘或窄屏/纵排时的下缘），不挡正在编辑的那一拍；改了马上写，没有“完成”按钮，换拍或关窗时把打到一半的字先写给原拍。

## 布局

- 窗头：左上为“一拍”标识与场名，标题位为一句话（就地编辑），副标题位为描述（自动长高最多 6 行）；右侧为确定度（定了 / 设想）、已发生、开端、结尾、日常开关、保存/只读状态与关闭按钮。
- 正文为两列键值对栏：左列定宽栏名（64px），右列自适应内容，依次为讲述、先后、时间、场、参与者、地点、标签、设定变化、前因、后果；超出窗口最大高度时正文区内滚动。
- 窄屏（标签宽 < 760px）或纵排时由宿主将 `dock` 与 `width`、`maxHeight` 调整到画布底部。

## 交互

- 开关、定值小块（`ChoiceGroup`）、下拉、标签、先后、时间、前因后果一点就写；一句话、描述、地点、“为什么”在回车或离开那一格时写。
- 换拍或调用 `flush()` 时先将尚未提交的一句话、描述、地点草稿发出给原 `beatId`。
- 标签栏支持：从已有标签中选择、输入不存在的名字选择“新建标签「…」”一步创建并挂载、点击已有标签芯片打开轻量锚定浮层修改名字/八格调色板颜色/隐藏/删除。
- 挑一拍（先后、场、前因、后果）经 `pick` 插槽就地展开在对应栏内。
- 打开时焦点落在 `data-bn-edit-text`；按 `Esc` 关窗（由宿主将焦点交还那一拍）。

## 数据

```ts
export interface Props {
    open: boolean;
    data: EditPanel | null;
    pickAt: EditPickAt;
    dock: string;
    width: number;
    maxHeight: number;
    parse: (text: string) => readonly TimeCandidate[];
    preview: (statement: BeatTime) => TimePreview;
    initialTimeText?: string;
    tellings?: readonly EditTelling[] | null;
    perspectives?: readonly {readonly id: string; readonly name: string}[];
    tellingGo?: boolean;
    tellingAdd?: boolean;
    readonly?: boolean;
    readonlyReason?: string | null;
    saving?: boolean;
    fieldErrors?: Readonly<Record<string, string>>;
}
```

- slots：`pick`（宿主注入就地挑一拍输入框）。
- expose：`focusField(field: "text" | "time"): Promise<void>`、`flush(): void`、`restoreDraft(field: "text" | "description" | "place", value: string): void`、`deactivate(): void`（切离所在页签时提交未落盘草稿并收起内部浮层）。
- attrs：不透传（根节点为 `FloatingWindow`）。

## 状态

- 默认、写入中（窗头显示“保存中…”）、只读（窗头写明原因，各栏禁用修改）、字数超限/栏内被拒错误（在对应栏下方以警示色显示原因并保留输入）。
- 链接项悬停背景与操作按钮显隐走 `--motion-fast`、`--ease-layout`。

## 隐藏通道理由

- `env:portal`：主窗口由 `FloatingWindow` 的 `teleport-target` 传送到宿主预留的 `dock` 选择器容器内，避免受画布 `overflow: hidden` 裁切（若目标容器未挂载则不打开）；标签芯片的轻量编辑弹层经 `AnchoredPopover` 传送到 `document.body`，窗口关闭或宿主调用 `deactivate()` 时立即收起。

## 不支持

- 不直接访问世界服务或撤销栈；所有读写均由共用宿主 `beat-edit-host.ts` 处理。
- 不含待定决策的拍板操作。
