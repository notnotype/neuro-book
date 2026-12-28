import {describe, expect, test} from "bun:test";
import {createBackLayers, type BackLayerHistory} from "../src/web/host/back-layers.js";

/**
 * 假的浏览器历史：记录是一串层数，`go` 与真的一样是异步的（排在定时器队列里），到了才发 `popstate`；越界的 `go` 不发。
 */
function mountHistory(initial: number[] = [0], at = initial.length - 1) {
    const entries = [...initial];
    let index = at;
    let navigating = false;
    const queue: Array<{run: () => void; ms: number; seq: number}> = [];
    let seq = 0;
    let layers!: ReturnType<typeof createBackLayers>;
    const later: BackLayerHistory["later"] = (run, ms) => {
        const task = {run, ms, seq: (seq += 1)};
        queue.push(task);
        return () => {
            const found = queue.indexOf(task);
            if (found >= 0) queue.splice(found, 1);
        };
    };
    const go = (delta: number) => {
        later(() => {
            const next = index + delta;
            if (next < 0 || next >= entries.length) return;
            index = next;
            layers.popped();
        }, 1);
    };
    layers = createBackLayers({
        depth: () => entries[index]!,
        position: () => index,
        push: (depth) => {
            entries.splice(index + 1, entries.length, depth);
            index += 1;
        },
        go,
        canForward: () => index < entries.length - 1,
        navigating: () => navigating,
        later,
    });
    /** 把排着的任务按时间先后跑完。 */
    const settle = () => {
        for (let steps = 0; queue.length > 0; steps += 1) {
            expect(steps).toBeLessThan(200);
            queue.sort((left, right) => left.ms - right.ms || left.seq - right.seq);
            queue.shift()!.run();
        }
    };
    const closed: string[] = [];
    const open = (name: string) => {
        const release = layers.open(() => closed.push(name));
        settle();
        return release;
    };
    return {
        layers,
        settle,
        open,
        closed,
        back: () => {
            go(-1);
            settle();
        },
        forward: () => {
            go(1);
            settle();
        },
        navigate: (value: boolean) => (navigating = value),
        /** 与真实浏览器 history.replaceState 一致：只替换当前条目，不截断前进历史。 */
        replaceCurrent: (depth: number) => {
            entries[index] = depth;
        },
        /** 与真实浏览器 history.pushState 一致：截断前进历史并压入新条目。 */
        pushPage: (depth: number) => {
            entries.splice(index + 1, entries.length, depth);
            index += 1;
        },
        canForward: () => index < entries.length - 1,
        where: () => ({index, depth: entries[index], length: entries.length}),
    };
}

describe("返回键先关最上面那层", () => {
    test("开两层：返回一次只关上面那层，再返回关下面那层，第三次才离开", () => {
        const history = mountHistory([0, 0]);
        history.open("drawer");
        history.open("lightbox");
        expect(history.where()).toEqual({index: 3, depth: 2, length: 4});
        history.back();
        expect(history.closed).toEqual(["lightbox"]);
        history.back();
        expect(history.closed).toEqual(["lightbox", "drawer"]);
        expect(history.where().index).toBe(1);
        history.back();
        expect(history.where().index).toBe(0);
    });

    test("用关闭按钮关掉的层把记录收回来：开关十次之后返回一次就离开", () => {
        const history = mountHistory([0, 0]);
        for (let round = 0; round < 10; round += 1) {
            const release = history.open("lightbox");
            release();
            history.settle();
        }
        expect(history.where()).toEqual({index: 1, depth: 0, length: 3});
        history.back();
        expect(history.where().index).toBe(0);
        expect(history.closed).toEqual([]);
    });

    test("后退还没到就又开了一层：等它到了再垫，返回仍然只关那一层", () => {
        const history = mountHistory([0, 0]);
        const release = history.open("a");
        release();
        history.layers.open(() => history.closed.push("b"));
        history.settle();
        expect(history.where()).toEqual({index: 2, depth: 1, length: 3});
        history.back();
        expect(history.closed).toEqual(["b"]);
        expect(history.where().index).toBe(1);
    });

    test("关掉下面那层（不是最上面的）只少垫一层，上面那层还能用返回关", () => {
        const history = mountHistory([0, 0]);
        const lower = history.open("lower");
        history.open("upper");
        lower();
        history.settle();
        expect(history.where().depth).toBe(1);
        history.back();
        expect(history.closed).toEqual(["upper"]);
    });

    test("返回关层之后按前进：不重新打开，停在原来那条记录上", () => {
        const history = mountHistory([0, 0]);
        history.open("lightbox");
        history.back();
        history.forward();
        expect(history.where()).toMatchObject({index: 1, depth: 0});
        expect(history.closed).toEqual(["lightbox"]);
        history.back();
        expect(history.where().index).toBe(0);
    });

    test("开着层时切了页：从新页面返回跳过死记录到原页面，前进也能回到新页面", () => {
        // [来处][评审页][评审页垫的一层][新页面]
        const history = mountHistory([0, 0, 1, 0]);
        history.back();
        expect(history.where().index).toBe(1);
        history.forward();
        expect(history.where().index).toBe(3);
    });

    test("开着层时刷新：记录里留着层数而页面上没有层，退回去对齐", () => {
        const history = mountHistory([0, 0, 1, 2]);
        history.layers.reconcile();
        history.settle();
        expect(history.where()).toMatchObject({index: 1, depth: 0});
    });

    test("路由正在切页时不动历史，切完再对齐", () => {
        const history = mountHistory([0, 0]);
        history.navigate(true);
        history.open("drawer");
        expect(history.where().length).toBe(2);
        history.navigate(false);
        history.layers.reconcile();
        history.settle();
        expect(history.where()).toMatchObject({index: 2, depth: 1});
    });

    test("S8 + R4：开着 1 层或 2 层时切去别的页面，前后历史都不留死条目；2 层离页走退回 depth=0 再 push，截断前进死记录", () => {
        const applyNav = (h: ReturnType<typeof mountHistory>, replace: boolean, releases: Array<() => void>) => {
            h.navigate(true);
            for (const release of releases) release();
            if (replace) h.replaceCurrent(0);
            else h.pushPage(0);
            h.navigate(false);
            h.layers.reconcile();
        };

        // 1 层且无前进历史：[首页(0), 板A(0), 板A垫层(1)] -> replace 覆盖 -> [首页(0), 板A(0), 板B(0)]
        const h1 = mountHistory([0, 0]);
        const releaseSheet = h1.open("sheet");
        expect(h1.where()).toEqual({index: 2, depth: 1, length: 3});
        const calls1: boolean[] = [];
        h1.layers.leave((replace) => {
            calls1.push(replace);
            applyNav(h1, replace, [releaseSheet]);
        });
        h1.settle();
        expect(calls1).toEqual([true]);
        expect(h1.where()).toEqual({index: 2, depth: 0, length: 3});
        expect(h1.canForward()).toBe(false);
        // 从板B按一次返回直接到板A(depth=0)，没有任何死条目。
        h1.back();
        expect(h1.where()).toEqual({index: 1, depth: 0, length: 3});

        // 2 层（R4）：[首页(0), 板A(0), 板A(1), 板A(2)] -> 退 2 步回板A(0) 再 push 板B(0)，前进历史必须被截断（canForward=false）。
        const h2 = mountHistory([0, 0]);
        const r1 = h2.open("fullscreen");
        const r2 = h2.open("sheet");
        expect(h2.where()).toEqual({index: 3, depth: 2, length: 4});
        const calls2: boolean[] = [];
        h2.layers.leave((replace) => {
            calls2.push(replace);
            applyNav(h2, replace, [r2, r1]);
        });
        h2.settle();
        expect(calls2).toEqual([false]);
        expect(h2.where()).toEqual({index: 2, depth: 0, length: 3});
        expect(h2.canForward()).toBe(false);
        // 在板B按前进无死记录可踩，停在板B；按返回一次直达板A(0)。
        h2.forward();
        expect(h2.where()).toEqual({index: 2, depth: 0, length: 3});
        h2.back();
        expect(h2.where()).toEqual({index: 1, depth: 0, length: 3});

        // 2 层关掉顶层后（当前 depth=1 但前进历史还挂着 depth=2）离页：同样退回 depth=0 再 push，截断前进死记录。
        const h2Back = mountHistory([0, 0]);
        const rb1 = h2Back.open("fullscreen");
        h2Back.open("sheet");
        h2Back.back();
        expect([h2Back.where(), h2Back.canForward()]).toEqual([{index: 2, depth: 1, length: 4}, true]);
        const calls2Back: boolean[] = [];
        h2Back.layers.leave((replace) => {
            calls2Back.push(replace);
            applyNav(h2Back, replace, [rb1]);
        });
        h2Back.settle();
        expect(calls2Back).toEqual([false]);
        expect(h2Back.where()).toEqual({index: 2, depth: 0, length: 3});
        expect(h2Back.canForward()).toBe(false);

        // 0 层：直接走 push（replace=false）。
        const h0 = mountHistory([0, 0]);
        const calls0: boolean[] = [];
        h0.layers.leave((replace) => calls0.push(replace));
        expect(calls0).toEqual([false]);
    });
});
