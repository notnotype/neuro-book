# Visual Recipes（`nb-ui` 高分视觉配方本）

本文件是 NeuroBook 与 `nb-ui` **唯一的跨组件高分视觉配方真相源**（L1 令牌 + L2 薄原语 + L3 Tailwind 组合写法），供实装与页面开发直接复用，减少重复造轮子与画面退化。

## 入选与维护规则

- **入选门槛**：该组合已经过开发者点头通过，**且预计第二处页面也会复用**；一次性单页装饰不入本。
- **职责分工**：单组件自身 API 与内部状态仍写回 `packages/nb-ui/src/components/**/<Name>.md`；跨组件排版与高频视觉结构记入本文件。
- **固定格式**：每条配方必须写清「适用场景 / 可复制代码片段 / 消费令牌 / 常见做坏的样子 / 通过稿参照」。

---

## 1. 设置分组卡（Settings Group Card）

- **适用场景**：设置页、偏好配置、连接与账号管理等需要把多项相关配置按主题归组的界面。
- **可复制代码片段**：
  ```html
  <section class="space-y-2">
    <h3 class="px-1 text-[var(--text-xs)] font-[var(--weight-medium)] text-[var(--text-secondary)]">
      模型接入
    </h3>
    <div class="rounded-[var(--radius-panel)] bg-[var(--bg-panel)] border border-[var(--border-color)] shadow-[var(--elevation-raised,none)] divide-y divide-[color-mix(in_srgb,var(--border-color)_65%,transparent)]">
      <div class="flex items-center justify-between gap-4 px-4 py-3">
        <div class="min-w-0">
          <div class="text-[var(--text-sm)] font-[var(--weight-medium)] text-[var(--text-main)]">
            默认写作模型
          </div>
          <p class="mt-0.5 text-[var(--text-xs)] text-[var(--text-secondary)]">
            3 个模型可用，密钥只存在这台电脑上
          </p>
        </div>
        <!-- 右侧放单个 L2 控件：Select / Switch / Button -->
      </div>
    </div>
  </section>
  ```
- **消费令牌**：`--radius-panel`、`--bg-panel`、`--border-color`、`--elevation-raised`、`--text-sm`、`--text-xs`、`--text-main`、`--text-secondary`、`--weight-medium`。
- **常见做坏的样子**：
  - 把分组标题塞进卡片里面再加一条粗分割线，压缩了内容呼吸感；
  - 卡片里再套一层同色圆角白卡片形成“套娃”；
  - 外层写死 `overflow-hidden` 把投影描边裁成只剩上边；
  - 副标题写内部实现（如“通过 RPC 协议透传”）而非用户能看懂的现状摘要。
- **通过稿参照**：[`ide-settings/index.html`](../../../.agents/works/w00066-workbench-redesign/tasks/t21-design-fidelity-audit/artifacts/comparison-board/prototypes/ide-settings/index.html)

---

## 2. 无底槽切换与单行筛选（`ViewSwitch` / `ChoiceGroup` / `FilterBar`）

- **适用场景**：替代已删除的灰底槽 `SegmentedControl`——同一内容换看法用 [`ViewSwitch`](../src/components/controls/ViewSwitch.md)，表单/设置里离散单选用 [`ChoiceGroup`](../src/components/form/ChoiceGroup.md)，带图标单行筛选且超出收进“更多”用 [`FilterBar`](../src/components/controls/FilterBar.md)。
- **可复制代码片段**：
  ```vue
  <script setup lang="ts">
  import {ChoiceGroup, ViewSwitch} from "@notnotype/nb-ui/components";

  const mode = ref<"tree" | "group">("tree");
  const appearance = ref<"light" | "dark">("light");
  </script>

  <template>
    <!-- 换看法：无底槽，选中项单独浮起亮纸片 -->
    <ViewSwitch
      v-model="mode"
      size="sm"
      :options="[
        {value: 'tree', label: '按目录', iconClass: 'i-lucide-folder-tree'},
        {value: 'group', label: '按分类', iconClass: 'i-lucide-layout-grid'},
      ]"
    />

    <!-- 表单定值：独立小块，支持 Field 上下文与错误态 -->
    <ChoiceGroup
      v-model="appearance"
      size="md"
      :options="[
        {value: 'light', label: '浅色', iconClass: 'i-lucide-sun'},
        {value: 'dark', label: '深色', iconClass: 'i-lucide-moon'},
      ]"
    />
  </template>
  ```
- **消费令牌**：`--control-h-sm`、`--control-h-md`、`--radius-control`、`--radius-button-md`、`--bg-sidebar`、`--accent-main`、`--accent-text`、`--motion-fast`、`--ease-layout`（由组件内部消费 `.nb-ui-plate`、`.nb-ui-plate-lift` 与 `.nb-ui-bold-stable`）。
- **常见做坏的样子**：
  - 退回灰底槽里放白块的分段条；
  - 筛选栏项不带图标导致难以扫读，或选中隐藏项后把前排项挤挪位；
  - 选中态文字变粗未预留粗体宽度，点一下让相邻项左右跳动。
- **通过稿参照**：[`switch-review/index.html`](../../../.agents/works/w00076-ui-fidelity-and-ux-overhaul/tasks/t15-replace-segmented-control/artifacts/switch-review/index.html)、[`filter-review/index.html`](../../../.agents/works/w00076-ui-fidelity-and-ux-overhaul/tasks/t15-replace-segmented-control/artifacts/filter-review/index.html)

---

## 3. 两层信息列表行（Two-Line Entity / Roster Row）

- **适用场景**：侧栏名单、Agent/Bot 列表、模型列表、资源条目等需要“一眼辨识主体 + 状态摘要”的列表项。
- **可复制代码片段**：
  ```html
  <button
    type="button"
    class="nb-focus-ring group flex w-full items-center gap-3 rounded-[var(--radius-control)] px-3 py-2 text-left transition-[background-color,color] duration-[var(--motion-fast)] ease-[var(--ease-layout)] hover:bg-[var(--bg-hover)] data-[active=true]:bg-[var(--accent-bg)]"
    data-active="false"
  >
    <!-- 真实头像/图标 + 状态圆点（不以彩色标签分类） -->
    <span class="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
      <span class="i-lucide-bot h-4 w-4" aria-hidden="true" />
      <span class="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-[var(--status-success)] ring-2 ring-[var(--bg-sidebar)]" />
    </span>
    <span class="min-w-0 flex-1">
      <span class="flex items-center justify-between gap-2">
        <span class="truncate text-[var(--text-sm)] font-[var(--weight-medium)] text-[var(--text-main)]">
          剧情审校助手
        </span>
        <span class="shrink-0 tabular-nums text-[var(--text-xs)] text-[var(--text-muted)]">
          3 条待核
        </span>
      </span>
      <span class="mt-0.5 block truncate text-[var(--text-xs)] text-[var(--text-secondary)]">
        正在核对第 14 章时间线一致性
      </span>
    </span>
  </button>
  ```
- **消费令牌**：`--radius-control`、`--bg-hover`、`--bg-subtle`、`--bg-sidebar`、`--accent-bg`、`--status-success`、`--text-sm`、`--text-xs`、`--text-main`、`--text-secondary`、`--text-muted`、`--weight-medium`、`--motion-fast`、`--ease-layout`。
- **常见做坏的样子**：
  - 选中态在左侧画一条粗边框色条（`border-left`）；
  - 删掉摘要只剩光秃秃一排名字，或反过来一行堆三四个彩色胶囊标签；
  - 选中后才临时插出数字角标或加粗无预留宽，导致同行或行高跳动。
- **通过稿参照**：[`bot-delegates/index.html`](../../../.agents/works/w00066-workbench-redesign/tasks/t21-design-fidelity-audit/artifacts/comparison-board/prototypes/bot-delegates/index.html)
