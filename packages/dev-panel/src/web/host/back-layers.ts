import {onScopeDispose, watch} from "vue";
import type {RouteLocationRaw, Router} from "vue-router";

/**
 * 返回键先关最上面那层（t27）：盖在页面上的层（放大看图、铺满、抽屉……）每开一层，就在浏览器历史里垫一条同地址的记录。
 *
 * 只认一条不变量：当前历史记录的 `nbdevLayer`（垫了几层）等于开着的层数。层开合之后 `reconcile` 把历史对齐到层数
 * （多开就 `push`，用 Esc 或按钮关掉就 `go(-n)` 收回），用户按返回让深度变小时反过来关层。记录不记是哪一层，所以乱序关闭、
 * 连开连关都走同一条路。`go` 是异步的：在它的 `popstate` 到之前不再动历史，否则新垫的记录会被这次后退吃掉。
 *
 * 深度比层数大的记录是死记录（刷新过，或关层之后又按前进、从别的页面退回来）：按这次移动的方向跳过它，不重新打开任何层。
 * 合同见 docs/panel.md 的“返回键与浮层”。
 */

export type BackLayerHistory = {
    /** 当前记录垫了几层。 */
    depth: () => number;
    /** 当前记录在会话历史里的序号，只用来判断一次移动是前进还是后退。 */
    position: () => number;
    push: (depth: number) => void;
    go: (delta: number) => void;
    /** 后面还有没有可前进的记录；不知道时答有（落空由超时兜住）。 */
    canForward: () => boolean;
    /** 路由正在切页：这时动历史会把切过去的那条记录撤掉。 */
    navigating: () => boolean;
    /** 延后执行，返回取消函数。 */
    later: (run: () => void, ms: number) => () => void;
};

/**
 * `go` 之后多久没有 `popstate` 就当它落空，重新对齐。落空发生在：页面 iframe 在开层之后自己记了历史（锚点跳转），这一步退的是它。
 */
const TRAVERSAL_TIMEOUT_MS = 800;

export type BackLayers = {
    /** 开一层；`close` 在用户按返回关到它时调用。返回值是这一层自己关掉时（Esc、按钮、卸载）的登记，可重复调用。 */
    open: (close: () => void) => () => void;
    /** 浏览器的 `popstate`。 */
    popped: () => void;
    /** 层数没变也重新对齐一次：路由切页结束、页面刚装上。 */
    reconcile: () => void;
    /**
     * 离开当前页前清掉垫层：0 层直接 `goTo(false)`（push）；1 层且后面没有前进历史时 `goTo(true)`（replace 就地覆盖垫层记录）；
     * 多于 1 层或后面仍有前进记录时先退到 depth=0 再 `goTo(false)`（push 自然截断前进历史），前后都不留死记录。
     */
    leave: (goTo: (replace: boolean) => void) => void;
};

export function createBackLayers(history: BackLayerHistory): BackLayers {
    const layers: Array<{close: () => void}> = [];
    let scheduledCancel: (() => void) | null = null;
    /** 正在等自己发出的 `go`；值是取消超时的函数。 */
    let traversing: (() => void) | null = null;
    /** 多层或带前进历史离页时挂起的导航：等 `go(-actual)` 退回 depth=0 后走 `push`（截断前进死记录）。 */
    let pendingLeave: ((replace: boolean) => void) | null = null;
    let lastPosition = history.position();
    let movingForward = false;

    function cancelScheduled(): void {
        scheduledCancel?.();
        scheduledCancel = null;
    }

    function reconcile(): void {
        // 等一拍：同一次点击里关一层又开一层、关掉浮层紧接着切页，都只看最后的结果。
        if (scheduledCancel !== null || pendingLeave !== null) return;
        scheduledCancel = history.later(apply, 0);
    }

    function apply(): void {
        scheduledCancel = null;
        if (traversing || pendingLeave !== null || history.navigating()) return;
        const actual = history.depth();
        const wanted = layers.length;
        if (actual < wanted) {
            for (let depth = actual + 1; depth <= wanted; depth += 1) history.push(depth);
        } else if (actual > wanted) {
            const delta = movingForward && history.canForward() ? 1 : wanted - actual;
            traversing = history.later(() => {
                traversing = null;
                movingForward = false;
                apply();
            }, TRAVERSAL_TIMEOUT_MS);
            history.go(delta);
            return;
        }
        movingForward = false;
        lastPosition = history.position();
    }

    return {
        open(close) {
            const layer = {close};
            layers.push(layer);
            reconcile();
            return () => {
                const at = layers.indexOf(layer);
                if (at < 0) return;
                layers.splice(at, 1);
                reconcile();
            };
        },
        popped() {
            const position = history.position();
            const own = traversing !== null;
            traversing?.();
            traversing = null;
            if (pendingLeave !== null) {
                const finish = pendingLeave;
                pendingLeave = null;
                movingForward = false;
                lastPosition = position;
                finish(history.depth() > 0);
                return;
            }
            if (!own) {
                movingForward = position > lastPosition;
                // 先从表里摘掉再关：`close` 触发的登记注销因此什么都不做。
                while (layers.length > history.depth()) layers.pop()!.close();
            }
            lastPosition = position;
            reconcile();
        },
        reconcile,
        leave(goTo) {
            cancelScheduled();
            layers.length = 0;
            movingForward = false;
            const actual = history.depth();
            if (actual <= 0) {
                goTo(false);
                return;
            }
            if (actual === 1 && !history.canForward()) {
                goTo(true);
                return;
            }
            traversing?.();
            pendingLeave = goTo;
            traversing = history.later(() => {
                traversing = null;
                const finish = pendingLeave;
                pendingLeave = null;
                finish?.(history.depth() > 0);
            }, TRAVERSAL_TIMEOUT_MS);
            history.go(-actual);
        },
    };
}

let installed: BackLayers | null = null;

/** 应用入口装一次。 */
export function installBackLayers(router: Router): void {
    let navigating = false;
    const layers = createBackLayers({
        depth: () => {
            const depth = (window.history.state as {nbdevLayer?: unknown} | null)?.nbdevLayer;
            return typeof depth === "number" ? depth : 0;
        },
        position: () => {
            const position = (window.history.state as {position?: unknown} | null)?.position;
            return typeof position === "number" ? position : 0;
        },
        // 经路由的 history 垫记录，它记的序号与回退方向才不会乱；这样不触发导航。
        push: (depth) => router.options.history.push(router.options.history.location, {nbdevLayer: depth}),
        go: (delta) => window.history.go(delta),
        canForward: () => (window as {navigation?: {canGoForward: boolean}}).navigation?.canGoForward ?? true,
        navigating: () => navigating,
        later: (run, ms) => {
            const timer = window.setTimeout(run, ms);
            return () => window.clearTimeout(timer);
        },
    });
    const settled = () => {
        navigating = false;
        layers.reconcile();
    };
    router.beforeEach(() => {
        navigating = true;
    });
    router.afterEach(settled);
    router.onError(settled);
    window.addEventListener("popstate", () => layers.popped());
    // 刷新之后记录里还留着刷新前垫的层数。
    void router.isReady().then(settled);
    installed = layers;
}

/**
 * 把一个开合状态登记成一层；`close` 把它关上。没装（单元测试挂组件）时什么也不做。
 * 要在组件 setup 或 effect scope 里调用。
 */
export function useBackLayer(isOpen: () => boolean, close: () => void): void {
    let release: (() => void) | null = null;
    watch(isOpen, (open) => {
        if (open && !release) {
            release = installed?.open(() => {
                release = null;
                close();
            }) ?? null;
        } else if (!open && release) {
            release();
            release = null;
        }
    }, {immediate: true});
    onScopeDispose(() => release?.());
}

/** 页面里的浮层由消息驱动，不是一个开合状态：直接开层。没装时返回空的登记。 */
export function openBackLayer(close: () => void): () => void {
    return installed?.open(close) ?? (() => undefined);
}

/**
 * 带着可能打开的返回层导航到别的路由：目标与当前不同且此刻有垫层时，1 层无前进历史走 `router.replace`
 * 就地覆盖，多层或有前进历史时先退回 depth=0 再走 `router.push` 截断前进死记录，均显式将 `nbdevLayer` 归 0。
 */
export function navigateFromLayers(router: Router, to: RouteLocationRaw): void {
    const resolved = router.resolve(to);
    if (!installed || resolved.fullPath === router.currentRoute.value.fullPath) {
        void router.push(to);
        return;
    }
    installed.leave((replace) => {
        // vue-router 的 replace 会把旧 history.state 浅拷贝到新记录上，显式把 nbdevLayer 归 0，
        // 否则 afterEach 的 reconcile 会以为新页面仍垫着一层而触发 history.go(-1) 弹回原页。
        const target = typeof to === "string"
            ? {path: resolved.path, query: resolved.query, hash: resolved.hash, state: {nbdevLayer: 0}}
            : {...to, state: {...(to.state ?? {}), nbdevLayer: 0}};
        if (!replace) {
            void router.push(target);
            return;
        }
        void router.replace(target);
    });
}
