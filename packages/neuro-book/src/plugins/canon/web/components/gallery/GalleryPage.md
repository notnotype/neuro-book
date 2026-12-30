---
标签: [state:inject]
别名: ["图鉴墙", "世界观图鉴", "Gallery"]
---

# GalleryPage

图鉴墙：一部作品的设定摊开来看（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 的“图鉴墙”），设定景的首页。只读：点一份打开它的条目页。它受控，条目、伏笔计数与看法都由宿主（`gallery-page.ts`）给，排法在 `gallery.ts`。

## 布局

内容列最宽 1160px，跟着编辑区的宽度排（容器查询），不看视口：

- **题头**：题名用展示字体，旁边一行写几份档案、牵涉几处剧情。
- **一行条件**：左边按种类的单行浮纸筛选（`FilterBar`，每项带线条图标与份数，数量为 0 的平时不出现，放不下的收进末端“更多”，选了收起的项原地显影且前排不挪位），右边“牵着伏笔”的开关与排序；容器窄于 580px 时筛选条独享整行宽，工具落到下方一行。没有伏笔计数时没有开关。
- **双联展签**（`GalleryPlate`）：牵涉剧情最多的两份。左边一枚藏书票：双线框、种类图标、右下角朱印取名字的末字；右边名字、简介两行、常同场的条目与牵涉几处剧情。整页铺与正文一致的洁净暖白纸面（`--canon-desk-bg` → `--panel-surface`），展签以柔和暖微底活页卡（`--canon-folio-bg`）加细边微影与底面拉开细腻层次，悬停时微抬并加深描边（减弱动效时不位移）。宽度不够并排时上下叠。
- **各类一段**：段头是类名与份数、一条发丝线；每份常态不画框（预留透明边保证零位移），悬停时浮出宣纸卡面与图标强调色。三列、两列、一列随宽度换。每份依次是图标、名字、第一次牵涉剧情的章，两行简介，最下面一行是次数与伏笔数。
- **分卷小柱**（`GalleryBars`）：两卷以上、并且有剧情排进了哪一卷才有，一卷一根，高度按这一份自己最多的一卷算，读屏念“卷一 3 处、卷二 1 处”。

## 交互

- 一份就是一个按钮（名字是可访问名称），Enter 与点击打开条目页；展签上常同场的条目各是一个小按钮，打开的是那一个。
- 换种类、开关伏笔、换排序时内容淡入；首次显示不播。

## 状态

- 读取中：题头照画，下面是占位的线条，`aria-busy`；读得快时不闪。
- 没读出来：一句话与“重试”。
- 还没有条目：一句话与“新建条目”。
- 筛得一份不剩：一句话与“看全部”。

## 数据

```ts
type GalleryPageProps = {
    status: "loading" | "failed" | "ready";
    items: readonly CatalogItem[];
    look: GalleryLook;
    kinds: readonly {readonly kind: string; readonly count: number; readonly iconClass: string}[];
    volumes: readonly string[];
    chapters: readonly ChapterRef[];
    /** 剧情数完了没有；没数完时不写次数。 */
    counted: boolean;
    foreshadows: ReadonlyMap<string, number> | null;
    creatable: boolean;
};
type GalleryPageEmits = {
    (event: "update:look", value: GalleryLook): void;
    (event: "open", id: string): void;
    (event: "create"): void;
    (event: "retry"): void;
};
```

## 隐藏通道理由

`state:inject`：界面文字经 nb-ui 的文字端口取（`useCanonText`）。
