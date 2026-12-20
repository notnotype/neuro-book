---
标签: [state:local]
---

# StoryBeatNetList

因果网图侧栏里的长列表（`w00039-t54` 第五段）：查找结果、大纲、检查三个页签都用它。只把滚动视口里（上下各多几行）的行挂在页面上，挂着的行数与总数无关（霜钟录检查一百多条、一万章时几万条也一样）。nb-ui 没有虚拟列表，这里按最小的需要写：行高由调用方给（每行一个定值，组头与条目可以不同），不量内容。

## 布局

- 一个竖着滚的视口（`nb-ui-scrollbar-thin`），里面一层撑出总高，挂着的行按算好的偏移绝对定位。
- 行的内容由插槽画（`row`，拿到这一行与它是不是当前行）；这里只给行的外壳：悬停底色、当前行的底色与字色。行两侧各让 4 像素、圆角，底色不盖住列表的焦点线。
- 当前行的样子同资源管理器与条目树的选中行：焦点在列表里是强调浅底（`--accent-bg`）与强调字色，焦点在别处（例如在画布上按 `F8`）是比悬停深一档的灰底。插槽里的次要文字在当前行上要随行的字色（`color: inherit`），弱化色在这两种底上对比不够。
- 组头（`kind: "group"`）与条目（`kind: "item"`）都是一行；组头吸在什么地方之类的效果不做。

## 交互

- 整个列表在 Tab 顺序里是一站（`role="listbox"`，`tabindex="0"`），当前行用 `aria-activedescendant` 指出，焦点不进行里。
- `↓`、`↑` 换到下一行、上一行（跳过 `option: false` 的行），`Home`、`End` 到两头；换行时发 `activate`，宿主决定这一行做什么（跳过去、展开）。
- 在组头上按 `Enter`、空格，或 `←`、`→`：发 `toggle`（`→` 只展开、`←` 只收起）；在条目上按 `Enter` 再发一次 `activate`。
- 带 `Alt`、`Ctrl`、`Meta` 的按键一律不管（`Alt+←` 是宿主的“返回”）。
- 点一行发 `activate`（组头另发 `toggle`）。
- 当前行变了（键盘或宿主换的）时把它滚进视口：已经看得到就不动。宿主可以用 `scrollToKey(key, "center")` 把某一行滚到中间（大纲跟着画布滚）。

## 数据

```ts
interface ListRowBase {
    readonly key: string;
    /** 行高（像素），每行一个定值。 */
    readonly h: number;
    readonly kind: "group" | "item";
    /** 能不能停在这一行上；缺省能。 */
    readonly option?: boolean;
    /** 组头：展开着（写 aria-expanded）。 */
    readonly expanded?: boolean;
}

props: {rows: readonly T[]; activeKey: string | null; label: string; overscan?: number /* 视口外上下各多挂几行，缺省 6 */}
emits: activate(key), toggle(key, open: boolean)
slots: row({row, active})
expose: scrollToKey(key, align: "nearest" | "center"), focus()
```

## 状态

- 空：不画行（空状态由页签自己写）。
- 根上 `data-bn-list-rows` 是挂在页面上的行数，`data-bn-list-total` 是总行数（验证虚拟化用）。
- 当前行的底色与字色随换行、随焦点进出列表过渡（`--motion-fast`）；悬停只改底色，不改布局。减弱动效时不过渡。
