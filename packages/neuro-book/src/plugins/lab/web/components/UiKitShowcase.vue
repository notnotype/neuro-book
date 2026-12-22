<script setup lang="ts">
/**
 * 全站组件风格展示台（w00066 t17）：把 nb-ui 的基础控件、一张真实的设定表单、浮层与确认、圆角体系放在同一屏，
 * 换主题、换明暗、拖到 390 宽时一眼看出哪里不对。全是真组件，没有为展示另画的样子；验收的做法见同名 .md。
 *
 * 自己是滚动容器（Lab 里撑满画布），内容列封顶 1120 宽、居中；各块按自己拿到的宽度折行（容器查询），不按视口。
 */
import {onBeforeUnmount, onMounted, ref} from "vue";
import UiKitFormFamily from "./ui-kit/UiKitFormFamily.vue";
import UiKitOverlays from "./ui-kit/UiKitOverlays.vue";
import UiKitStateMatrix from "./ui-kit/UiKitStateMatrix.vue";

/* 圆角样块：同样大小的方块只换圆角，写令牌名与此刻量到的像素，换主题时跟着变。 */
const RINGS = [
    {token: "--radius-window", label: "窗口"},
    {token: "--radius-panel", label: "卡片"},
    {token: "--radius-menu", label: "菜单"},
    {token: "--radius-control", label: "控件"},
    {token: "--radius-button-sm", label: "小按钮"},
] as const;

const rulerRef = ref<HTMLElement | null>(null);
const measured = ref<Record<string, string>>({});
let observer: MutationObserver | null = null;

function measure(): void {
    const ruler = rulerRef.value;
    if (ruler === null) return;
    const next: Record<string, string> = {};
    for (const ring of ruler.querySelectorAll<HTMLElement>("[data-ring]")) {
        next[ring.dataset.ring ?? ""] = getComputedStyle(ring).borderTopLeftRadius;
    }
    measured.value = next;
}

onMounted(() => {
    measure();
    // 主题与明暗写在 <html> 的属性上（nb-ui 的配色与主题装载），换了以后重新量。
    observer = new MutationObserver(measure);
    observer.observe(document.documentElement, {attributes: true, attributeFilter: ["data-nb-theme", "data-nb-appearance", "style", "class"]});
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
    <div class="ui-kit" data-ui-kit>
        <div class="ui-kit__column">
            <section class="ui-kit__section" aria-labelledby="ui-kit-controls">
                <h2 id="ui-kit-controls" class="ui-kit__title">基础控件</h2>
                <UiKitStateMatrix />
            </section>

            <section class="ui-kit__section" aria-labelledby="ui-kit-form">
                <h2 id="ui-kit-form" class="ui-kit__title">设定表单</h2>
                <UiKitFormFamily />
            </section>

            <section class="ui-kit__section" aria-labelledby="ui-kit-overlays">
                <h2 id="ui-kit-overlays" class="ui-kit__title">浮层与确认</h2>
                <UiKitOverlays />
            </section>

            <section class="ui-kit__section" aria-labelledby="ui-kit-radius">
                <h2 id="ui-kit-radius" class="ui-kit__title">圆角</h2>
                <div ref="rulerRef" class="ui-kit__ruler">
                    <figure v-for="ring in RINGS" :key="ring.token" class="ui-kit__swatch">
                        <div class="ui-kit__tile" :data-ring="ring.token" :style="{borderRadius: `var(${ring.token})`}" />
                        <figcaption class="ui-kit__caption">{{ ring.label }}<span class="ui-kit__value">{{ measured[ring.token] ?? "" }}</span></figcaption>
                    </figure>
                    <!-- 槽里的纸：从控件圆角推出来的那一档（分段、数字），不是令牌，量出来看同心 -->
                    <figure class="ui-kit__swatch">
                        <div class="ui-kit__paper nb-ui-trough">
                            <span class="nb-ui-trough-paper ui-kit__paper-sheet" data-ring="paper" />
                        </div>
                        <figcaption class="ui-kit__caption">槽里的纸<span class="ui-kit__value">{{ measured.paper ?? "" }}</span></figcaption>
                    </figure>
                </div>
            </section>
        </div>
    </div>
</template>

<style scoped>
.ui-kit {
    height: 100%;
    overflow-y: auto;
    scrollbar-gutter: stable;
    background: var(--bg-panel);
    color: var(--text-main);
}

.ui-kit__column {
    box-sizing: border-box;
    width: 100%;
    max-width: 1120px;
    margin-inline: auto;
    padding: 32px clamp(16px, 4vw, 40px) 56px;
    display: flex;
    flex-direction: column;
    gap: 48px;
}

.ui-kit__section {
    display: flex;
    flex-direction: column;
    gap: 20px;
}

.ui-kit__section + .ui-kit__section {
    padding-top: 40px;
    border-top: var(--border-w) solid var(--divider);
}

.ui-kit__title {
    margin: 0;
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    line-height: 24px;
}

/* 圆角样块：同样大小的方块只换圆角，并排比较；宽度不够就折行。 */
.ui-kit__ruler {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 20px 24px;
}

.ui-kit__swatch {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.ui-kit__tile {
    box-sizing: border-box;
    width: 112px;
    height: 80px;
    border: var(--border-w) solid var(--border-strong);
    background: var(--bg-subtle);
}

.ui-kit__caption {
    display: flex;
    gap: 8px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.ui-kit__value {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ui-kit__paper {
    box-sizing: border-box;
    display: flex;
    width: 112px;
    height: var(--control-h-md);
    padding: 2px;
}

.ui-kit__paper-sheet {
    flex: 1;
}
</style>
