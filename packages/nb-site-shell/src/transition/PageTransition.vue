<script setup lang="ts">
/**
 * 时序与高度的约定见同名文档。过渡类与叠放规则在 `../tailwind.css`：类挂在插槽根元素上，那是调用方的作用域。
 *
 * 容器高度不用脚本量：旧页在时只有最早离开的那一个留在排版流里（规则里用 `:has` 与兄弟选择器认），它一移出页面，下一页当场回到
 * 流里。Vue 先移除节点、再同步调 `after-leave`，所以调用方在事件里读到的已经是新页的排版。
 */
import {shallowRef} from "vue";
import type {HTMLAttributes} from "vue";

const props = withDefaults(defineProps<{fill?: boolean} & /* @vue-ignore */ HTMLAttributes>(), {fill: false});
const emit = defineEmits<{"after-leave": []}>();

// 按元素记账：过渡中途又换页时，同时有几个在进出，要全部走完才算落定。
const leaving = new Set<Element>();
const entering = new Set<Element>();
const running = shallowRef(false);

function sync(): void {
    running.value = leaving.size > 0 || entering.size > 0;
}

function onBeforeLeave(element: Element): void {
    element.setAttribute("inert", "");
    leaving.add(element);
    sync();
}

function release(element: Element): void {
    // 被缓存的页（`KeepAlive`）以后会带着同一个节点回来，`inert` 不能留在上面。
    element.removeAttribute("inert");
    leaving.delete(element);
    // 旧页都走了，叠在下面等着的那一页开始看得见，放开它。
    if (leaving.size === 0) for (const page of entering) page.removeAttribute("inert");
    sync();
}

function onAfterLeave(element: Element): void {
    release(element);
    if (leaving.size === 0) emit("after-leave");
}

/**
 * 旧页在场时进入页还看不见，却叠在上面：不挡的话，点在旧页上的第二下、一次 Tab 会落到看不见的按钮上。Vue 先调旧页的
 * `before-leave`、再调新页的 `before-enter`，所以这里看得出有没有旧页。节点这时还没插进页面，里面不会有焦点；之后只摘属性，
 * 用户在淡入期间放进新页的焦点不动。页面在 `onMounted` 里调的 `focus()` 在这段时间里不生效。
 */
function onBeforeEnter(element: Element): void {
    if (leaving.size > 0) element.setAttribute("inert", "");
    entering.add(element);
    sync();
}

function onEnterDone(element: Element): void {
    entering.delete(element);
    sync();
}
</script>

<template>
    <div
        class="nb-site-transition"
        :class="{'nb-site-transition--fill': props.fill}"
        :data-nb-site-transitioning="running ? '' : undefined"
        data-nb-site-transition
    >
        <!-- `type="transition"`：调用方的根元素上若有循环动画，Vue 不能按它的时长等。 -->
        <Transition
            name="nb-site-page"
            type="transition"
            @before-leave="onBeforeLeave"
            @after-leave="onAfterLeave"
            @leave-cancelled="release"
            @before-enter="onBeforeEnter"
            @after-enter="onEnterDone"
            @enter-cancelled="onEnterDone"
        >
            <slot />
        </Transition>
    </div>
</template>
