---
标签: [state:inject]
别名: ["三段语境预览", "校勘预览稿纸", "Search Preview Pane"]
验证入口: SearchPanel
---

# SearchPreviewPane

右栏书籍稿纸级三段语境预览区（`docs/specs/search/search.md` 输出 9、14、19）：消费 `--font-display` 书宋与 `34em` 阅读版心，完整渲染当前命中段落及其前后相邻自然段，顶部展示卷章面包屑、字数与段数、上下处步进与「跳入正文 ↵」；安全替换态自动切换为行内红绿校勘 Diff（`--diff-del-bg` / `--diff-add-bg`，兼备删除线与下划线）并提供单处「豁免此处 / 恢复此处」与「仅替换此处」；当前命中以暖金底加底线标出，`relatedTerms` 里的其他称呼用同色更浅、不带底线的一档，不参与步进与替换；选中设定条目或剧情伏笔时切换为对应的设定笺/伏笔状态卡片。

## 数据

```ts
interface Props {
    hit: SearchHit | null;
    hitIndex: number;
    totalHits: number;
    context: SearchHitContext | null;
    contextLoading: boolean;
    chapterSlot: ChapterDistributionSlot | null;
    replaceMode: boolean;
    replacement: string;
    plannedEdit: ReplaceEditPreview | null;
    exempted: boolean;
    executingReplace: boolean;
    /** 与当前查找同指一个设定的称呼，弱标在三段语境里；默认 [] */
    relatedTerms?: ReadonlyArray<string>;
    narrowBackVisible?: boolean;
}

type Emits = {
    step: [delta: 1 | -1];
    "open-target": [target: SearchOpenTarget];
    "toggle-exempt": [hit: SearchHit];
    "replace-single": [hit: SearchHit];
    back: [];
};
```

无插槽与 `expose` API，未声明 attrs 透传到根节点。

## 隐藏通道理由

- `state:inject`：经 `useSearchText()` 读取插件国际化目录。
