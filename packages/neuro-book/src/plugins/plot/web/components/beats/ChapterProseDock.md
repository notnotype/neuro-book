---
标签: [state:inject, state:controlled, env:portal]
别名: ["稿子页的底栏"]
验证入口: ChapterCheatView
---

# ChapterProseDock

“稿子”页的底栏：上面一行照看着的那一版说一句再改，下面一行是“再写一版”、三个点与这一页唯一的主按钮。合同见 [`plot/author-ui`](../../../../../../../../docs/specs/plot/author-ui.md) 输出 41。

## 布局与交互

- 平时：输入框写着“照第 N 版说一句再改”，回车或点右端的箭头发出，发出后清空；没写字时箭头是浅色，不能发。
- 主按钮的字由 `prose.primary` 给，写明会怎么落（用这一版、接在后面、换掉整章、换成第 N 版、继续用这版）；连点两下只算一次。没看着哪一版时没有它。
- 面板窄于 320 像素时“再写一版”只留图标，把地方让给主按钮。
- 三个点：“看后台写作记录”，有写好没定的时还有“全部不要”。
- 正在写：输入框收起，只剩写到多少字与“停下”；正在润时是“留初稿”。
- 一版都没有：写“还没出稿”，给“回节拍”。

## 数据

```ts
type Props = {
    prose: ChapterProseUi;
    /** 这部作品此刻只读的原因：不能写进正文，也不再起新的。 */
    blocked?: string | null;
};
/** 写到一半的那句话；由面板按章留着。 */
type Model = string;
type Emits = (event: "back") => void;
```

没有插槽与 expose。

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
- `state:controlled`：几个动作都发给 `prose`，组件不记状态。
- `env:portal`：三个点的菜单由 nb-ui 的 `DropdownMenu` 送到 `body`。
