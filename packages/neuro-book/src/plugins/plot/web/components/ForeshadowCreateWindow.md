---
标签: [state:local, state:inject, env:portal]
别名: ["新建伏笔窗口", "New foreshadowing window"]
验证入口: ForeshadowBoard
---

# ForeshadowCreateWindow

“+ 新建伏笔”的浮动窗口（[`plot/author-ui.md`](../../../../../../../docs/specs/plot/author-ui.md) 输出 11）。不挡页面（`FloatingWindow`，窗体圆角取 `--radius-window`），有没保存的改动时关窗先问。

## 布局与交互

- 名字（必填，打开时聚焦）；种类（下拉）与重要程度（`ChoiceGroup` 独立选块：主线、支线、细节）一行；放到哪（`ChoiceGroup`：排入章节、先放待排）与“埋在第几章”（数字框，初值是所选位置的下一章）一行，先放待排时数字框不出。没有章时只能先放待排，“排入章节”停用并悬停说明原因。
- 名字空着点“新建”时字段标红；失败原因写在表单最下面的播报区（`role="alert"`），不挤动字段。
- 保存由宿主做（`submit`），进行中按钮转圈、窗口忙；成功后窗口关上。

## 数据

```ts
interface CreateForeshadowInput {
    name: string;
    kind: string;
    importance: string;
    /** 埋在第几章；null 是先放待排。 */
    chapter: number | null;
}

type ForeshadowCreateWindowProps = {
    open: boolean;
    total: number;
    suggested: number;
    /** 打开时先选“先放待排”。 */
    later?: boolean;
    submit: (input: CreateForeshadowInput) => Promise<string | null>;
};

type ForeshadowCreateWindowEmits = {
    (event: "update:open", value: boolean): void;
};
```

## 状态

打开、关闭的动效归 `FloatingWindow`；“排入章节”“先放待排”切换时数字框随之出现或消失，不做过渡（同一行里的可选字段，行高不变）。

## 隐藏通道理由

- `env:portal`：窗口经 nb-ui `FloatingWindow` 传送（目标同它）。
- `state:inject`：界面文字经注入的文字端口取。
- `state:local`：表单草稿、进行中与失败原因。
