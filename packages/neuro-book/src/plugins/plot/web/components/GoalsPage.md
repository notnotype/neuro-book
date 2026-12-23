---
标签: [state:inject, io:read]
别名: ["目标表", "Goals"]
---

# GoalsPage

编辑区里的“目标表”一页（[`plot/author-ui.md`](../../../../../../../docs/specs/plot/author-ui.md) 输出 2 到 6、14、15）：canon 交的页头、按人筛、“也列达成与放弃的”开关、主要角色一组一组。数据来自一次 `nbook.plot/author` 的 `goals`（全部主要角色），挂在窗口的读取层里；按人筛在页面里做。

## 布局与交互

- 工具条：按人筛的选择（“所有主要角色”与各人）、“也列达成与放弃的”开关、“新建目标”。单独一页时在页头的工具条插槽里；在因果景的枢纽里（`hub`）在岛头 `HubBar` 里，“在看”放在正文上面。
- 正文封顶 980 像素，右上角写“N 位角色 · M 条目标”；各组（`GoalGroup`）在同一张纸上。收起的组存在标签的状态里。
- 点冲突：对方在表上就滚过去、亮 2.2 秒（被筛掉或收着时先放开），不在就打开它的条目页。点基于：枢纽里发 `reveal-secret`，单独一页时打开条目页。
- 组多于一页（50 组）时末尾“再显示”。

## 数据

```ts
interface GoalsPageState {
    position: string;
    planned: boolean;
    /** 只看这个人；null 是所有主要角色。 */
    holder: string | null;
    finished: boolean;
    /** 收起的组（持有者 id）。 */
    collapsed: string[];
}

type GoalsPageProps = {
    reads: CanonReads;
    client: PlotAuthorClient;
    state: GoalsPageState;
    open: (id: string) => void;
    /** 在因果景的枢纽里；默认 false。 */
    hub?: boolean;
};

type GoalsPageEmits = {
    /** 枢纽里点了“基于某个秘密”。 */
    (event: "reveal-secret", point: string): void;
};
```

没有插槽与 expose。

## 状态

同“谁知道什么”（`SecretsPage`）；没有主要角色时写“还没有主要角色”。

## 隐藏通道理由

同 `SecretsPage`。
