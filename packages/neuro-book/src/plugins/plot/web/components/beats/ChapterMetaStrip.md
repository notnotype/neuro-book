---
标签: [state:local, state:inject]
别名: ["作用与字数", "不能说破"]
---

# ChapterMetaStrip

节拍上面的一条：本章作用、目标字数与不能说破的。都没填、又没在填时整条不出现。

## 布局与交互

- 平时只写填了的，右边“改”；打开后作用是六枚可多选的按钮，字数是一格数字，不能说破的一行一条，能加能删。
- 字数只收 1 到 100000 的整数，填错时标出来不存，离开时换回存着的数；清空是不设。
- 不能说破的存不上时原因写在下面、正在加的那句留着。

## 数据

```ts
type Props = {
    open: boolean;
    roles: readonly ChapterRole[];
    target: number | null;
    avoid: readonly string[];
    /** 返回没写成的原因，写成了是 null。 */
    saveAvoid: (avoid: readonly string[]) => Promise<string | null>;
    blocked?: string | null;
    /** “不能说破”里写着还没加上的字，由宿主按章留着。 */
    rule?: string;
};
type Emits = {"update:open": [open: boolean]; "update:roles": [roles: readonly ChapterRole[]]; "update:target": [target: number | null]; "update:rule": [rule: string]};
```

## 隐藏通道理由

- `state:local`：填到一半的字数与存的结果。
- `state:inject`：经 `usePlotText()` 取翻译端口。
