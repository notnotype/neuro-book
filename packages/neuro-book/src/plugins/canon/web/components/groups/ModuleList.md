---
标签: [state:local, state:inject]
别名: ["技能列表", "物品栏", "关系列表", "Module List"]
---

# ModuleList

技能、物品栏、关系三个分页的展示层（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 58）：一行一项的列表，只收属性、发事件；绑定层 `ModuleListView` 把 `context` 折成它的属性，并经插槽放进数量的就地改编辑器。Lab 里直接挂它。

## 布局与交互

- 一行一项，行与行之间一条发丝线。`shape` 定一行里放什么：
  - `skill`：第一行名字（粗）、等级小签（写长了截断、悬停看全文）；有消耗时另起一行写“消耗”（警告色阶的琥珀色）；再下面是说明，最多两行，多的截断。
  - `bag`：一行：名字、紧跟的说明（次要色，一行放不下截断）、右端数量。数量写“×3”，等宽数字；数量是 1 或未知时按钮里不写字（读屏名照样写数量），那一格占着位，指着这一行、键盘焦点在这一行里时淡出“×1”或“—”，仍可点。
  - `rel`：四列表格（对象、关系与备注、态度与缘由、称呼，窄于 480px 时叠成单列），对象名（链接色，点了发 `open-entry`），非空态度以温和胶囊小签呈现，整行悬停轻柔提亮。关系空着写“什么关系”（淡色）。
  - `members`（组织的成员，输出 60）：同 `rel`，第二格是职位（空着写“什么职位”），没有备注。
- 名字（`rel` 是关系那一格，`members` 是职位那一格）是按钮，点了发 `edit(id)`：改这一项（元素对话框归宿主）。数量按钮点了发 `count(id, 按钮)`，编辑器经 `editor` 插槽锚在它上面。行尾“更多”菜单：“改”发 `edit`、“去掉”发 `remove`。
- 列表下面“添加技能”“添加物品”“添加关系”，发 `add`。空着时列表的位置写“还没有技能”“还没有随身物品”“还没有记下关系”，添加按钮照旧在下面。
- 写不了时（`editReason` 非空）名字、数量、更多与添加都不可用、悬停写原因；关系的对象链接照旧能点（只是打开条目）。

## 数据

```ts
interface ModuleListRow {
    readonly id: string;
    /** 名字；`rel` 是对象条目的名字。 */
    readonly name: string;
    /** `skill` 的等级、`rel` 的关系；没有时为 null。 */
    readonly tag?: string | null;
    /** `skill` 的消耗。 */
    readonly cost?: string | null;
    /** 说明、备注。 */
    readonly note?: string | null;
    /** `bag` 的数量；未知为 null。 */
    readonly count?: number | null;
}

type ModuleListProps = {
    shape: "skill" | "bag" | "rel" | "members";
    rows: readonly ModuleListRow[];
    /** 写不了的原因；可以写时为空。 */
    editReason?: string;
    /** 数量按钮的 `data-edit` 写完整路径（`<命名空间>.<列表>[<id>].数量`），宿主保存以后按它把焦点还回来；缺省不写。 */
    countPath?: (id: string) => string;
};

type ModuleListEmits = {
    (event: "edit", id: string): void;
    (event: "remove", id: string): void;
    (event: "add"): void;
    (event: "count", id: string, anchor: HTMLElement): void;
    (event: "open-entry", id: string): void;
};
```

插槽 `editor`：`{id, anchor}`，数量的就地改编辑器（浮层，锚在 `anchor`）。

## 状态

- 加一项、去掉一项：新行淡入并从 0.97 放大，去掉的淡出，别的行滑到新位置（`--motion-base`、`--ease-layout`；移动 `--motion-move`）；减弱动效时不过渡。
- 数量换了：数字直接换（等宽数字，不跳位），不做补间。
- 数量 1 与未知的那一格淡入淡出（`--motion-fast`），只动透明度；没有悬停的设备（触屏）上常显。
- 空着与有内容之间换（第一项加上、最后一项去掉）：原地淡入淡出（`--motion-fast`），不位移。减弱动效时都不过渡。

## 测试与 Lab

`ModuleList.dom.test.ts`；Lab 场景在 `canon/web/lab/groups.scenes.ts`（技能、物品栏、关系、空着、写不了、英文界面）。

## 约束

- 不读 `context`，不写入；数据形状由 `ModuleListView` 从列表字段折出。
- 一行的高度不随悬停变化：数量那一格常驻占位，只换透明度。名字、对象名截断时悬停看全名。
