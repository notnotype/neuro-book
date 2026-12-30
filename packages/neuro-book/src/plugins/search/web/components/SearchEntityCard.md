---
标签: [state:inject]
别名: ["设定实体卡", "别名联动芯片", "Search Entity Card"]
验证入口: SearchPanel
---

# SearchEntityCard

左栏顶部置顶的设定实体智能卡（`docs/specs/search/search.md` 输出 12）：当查询词命中 `nb-canon` 设定条目主名或别名时展示条目种类、主名、简介、出场状态与「设定笺详情」直达按钮；若该条目存在别名，渲染带勾选标记、可选马甲/称呼语境标注与各自全书命中计数的别名联动芯片，点击可动态剔除或纳入指定别名。替换态不渲染本卡：那时按字面查找，别名不参与，左栏直接从可勾选的卷章开始，设定卡入口由面板上方提醒里的「直达设定卡改名」给出。

## 数据

```ts
interface Props {
    entity: SearchEntityCardModel;
    excludedAliases: ReadonlySet<string>;
    aliasCounts: Readonly<Record<string, number>>;
}

type Emits = {
    "toggle-alias": [term: string];
    "open-entry": [entryId: string];
};
```

无插槽与 `expose` API，未声明 attrs 透传到根节点。

## 隐藏通道理由

- `state:inject`：经 `useSearchText()` 读取插件国际化目录。
