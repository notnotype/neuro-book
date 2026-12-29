---
标签: [state:local, state:inject, env:portal]
别名: ["谁知道什么", "Who Knows What"]
---

# SecretsPage

编辑区里的“谁知道什么”一页（[`plot/author-ui.md`](../../../../../../../docs/specs/plot/author-ui.md) 输出 2 到 10）：canon 交的页头、分段筛选、选要看的人与保密表。数据来自一次 `nbook.plot/author` 的 `secrets`，挂在窗口的读取层里（canon 的读取服务的外部列表），世界变了、窗口换了线以后与 canon 的读取同一轮换上。

## 布局与交互

- 最上面是 canon 的页头（`PageHead`）：标题、两条以上线时的线选择、位置选择、“按计划”。
- 工具条：单行无底槽筛选栏（`FilterBar`：全部、只有读者知道、读者还不知道、没打算怎么揭，每项带线条图标与条数；条数为 0 的分段平时不出现，放不下的收进末端“更多”且前排不挪位）、“选要看的人”、“新建秘密”。单独一页时在页头的工具条插槽里；在因果景的枢纽里（`hub`）在岛头 `HubBar` 里，“在看”放在正文上面。
- 正文封顶 1280 像素；表的右上角一排图例（`KnowingMark`），窄版没有。
- `reveal` 给了一个秘密时滚到那一行、亮一下；被分段筛掉时先换回“全部”。
- 下面是表（`SecretsMatrix`）；容器宽度不足 640 像素时换成一行一条的列表。一页 200 行，读不完时末尾“再显示（还有 N 项）”。
- 点一格记下这个人知不知道（`KnowingCellPopover`）：记过的能改，也能“清除记录”。
- 秘密的“更多”里能编辑（与新建同一个窗口）和删除。删除先确认，写明会一起去掉的记录。
- 秘密与人的名字点了打开它的条目页（页面给的 `open`）。

## 数据

```ts
interface SecretsPageState {
    /** 位置选择的值；空串是缺省位置。 */
    position: string;
    planned: boolean;
    segment: "all" | "readerOnly" | "readerUnaware" | "noPlan";
    /** 选的人；null 是还没选过（服务按缺省选：主要角色里按名字的前 3 个；没有主要角色时选已经有知情记录的人，再没有选出场的人）。 */
    people: string[] | null;
}

type SecretsPageProps = {
    /** canon 的读取服务（窗口的读取层、页头、位置）。 */
    reads: CanonReads;
    /** `nbook.plot/author` 的调用。 */
    client: PlotAuthorClient;
    /** 标签的状态；就地改它（编辑器给的响应式对象）。 */
    state: SecretsPageState;
    /** 打开一个条目的条目页。 */
    open: (id: string) => void;
    /** 在因果景的枢纽里；默认 false。 */
    hub?: boolean;
    /** 新建一个人物；给了时，一个人都没有的空浮层里有“新建人物”。 */
    newEntry?: () => void;
    /** 要滚到的秘密；`token` 换了就再滚一次。 */
    reveal?: {readonly point: string; readonly token: number} | null;
};
```

没有事件、插槽与 expose。

## 状态

- 没有绑定项目：一句“打开作品后可用”。
- 第一次读取期间：“读取中…”（`role="status"`）。之后重读期间保留旧内容。
- 读取失败：`ReadFailure` 写原因与“重试”（有旧内容时跟在内容后面、吸在视口底部）；线读不到写“这条线读不到”。
- 没有秘密：一句“还没有秘密”。分段筛完一个都不剩时另写一句，不说成没有秘密。

## 隐藏通道理由

- `state:local`：新建/编辑秘密窗口草稿、删除确认状态及锚定知情/计划浮层的快照绑定。
- `state:inject`：经 `usePlotText()` 与 `useText()` 取宿主注入的界面文字端口。
- `env:portal`：新建/编辑秘密经 `FloatingWindow`、删除确认经 `AlertDialog`、格子编辑经 `KnowingCellPopover`（`Popover`）传送至 `document.body`。
