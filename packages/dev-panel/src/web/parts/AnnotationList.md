---
标签: ["state:local"]
---

# AnnotationList

产物页侧栏的标注列表（t27）：展示草稿或已提交答复里的全部结构化标注（用户框选的元素/局部区域，以及对 Agent 标注的回复）。点击条目滚到画布对应位置；草稿态支持就地编辑一句话和删除；目标元素从页面里消失时仍保留条目并标明“原来的位置没了”。

## 布局

- 可选标题行（传 `title` 时显示，例如“标注 N”），下接细线分隔的纵向条目列表（`border-b nbdev-divider`），不套卡片外框、不加左侧色条。
- 每条两行：
  - 首行：紧凑编号徽标（回复 Agent 标注显示原编号如 `红7`，普通标注显示序号 `1、2…`）+ 位置摘要按钮（点击触发 `reveal` 定位到页面）+ 缺失标签（命中 `missingIds` 时显示“原来的位置没了”）+ 右侧动作图标按钮（定位、编辑、删除，尺寸 `xs` 24×24px）。
  - 次行：标注正文（保留换行，可点定位）；进入编辑态时替换为 `Textarea` 与“保存”“取消”按钮。

## 交互

- 点条目位置或正文发 `reveal(annotation)`；缺失位置的条目仍保留在列表中，定位按钮禁用。
- 点编辑按钮切到行内编辑，`Enter`（不按 Shift）保存、`Esc` 取消；保存时若内容去掉空白为空则按钮禁用。
- 点删除按钮发 `remove(id)`。

## 数据

```ts
interface AnnotationListProps {
    /** 标注条目列表；必填 */
    annotations: readonly AnswerAnnotation[];
    /** 页面上已找不到目标元素的标注 id 集合；可选 */
    missingIds?: ReadonlySet<string>;
    /** 是否允许编辑与删除（草稿态 true，答复记录只读态 false）；默认 true */
    editable?: boolean;
    /** 提交中或表单只读时禁用编辑与删除；默认 false */
    disabled?: boolean;
    /** 可选分组标题（如“标注”）；省略时不画标题行 */
    title?: string;
}

interface AnnotationListEmits {
    /** 点击某条标注：宿主让页面滚到对应元素或区域 */
    reveal: [annotation: AnswerAnnotation];
    /** 行内编辑保存 */
    update: [id: string, note: string];
    /** 删除某条草稿标注 */
    remove: [id: string];
}
```

没有插槽与 expose。

## 状态

- 默认：直接展示条目列表；按钮悬停走 nb-ui `IconButton` / `Button` 过渡。
- 行内编辑：切换为 `Textarea` 并自动聚焦；点击别条编辑或列表里删除当前编辑项时自动收起。
- 空：不渲染列表（由宿主决定是否展示空态动作按钮）。

## 不支持

- 不负责持久化和提交请求；数据由宿主草稿或答复记录受控传入。
