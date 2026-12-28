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
        replaceCurrent: (depth: number) => {
            entries[index] = depth;
            entries.splice(index + 1);
        },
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

    test("S8：开着 1 层或 2 层时切去别的页面，用 replace 就地覆盖垫层记录，历史里不留死 depth=1 条目，卸载注销也不反跳", () => {
        // 1 层：[首页(0), 板A(0), 板A垫层(1)] -> 切去板B -> [首页(0), 板A(0), 板B(0)]
        const h1 = mountHistory([0, 0]);
        const releaseSheet = h1.open("sheet");
        expect(h1.where()).toEqual({index: 2, depth: 1, length: 3});
        const calls1: boolean[] = [];
        h1.layers.leave((replace) => {
            calls1.push(replace);
            // 模拟 Vue Router 导航：先置 navigating=true、卸载旧页调 releaseSheet、再 replaceState 把当前项 depth 归 0。
            h1.navigate(true);
            releaseSheet();
            h1.replaceCurrent(0);
            h1.navigate(false);
            h1.layers.reconcile();
        });
        h1.settle();
        expect(calls1).toEqual([true]);
        expect(h1.where()).toEqual({index: 2, depth: 0, length: 3});
        // 从板B按一次返回直接到板A(depth=0)，没有任何死条目。
        h1.back();
        expect(h1.where()).toEqual({index: 1, depth: 0, length: 3});

        // 2 层：[首页(0), 板A(0), 板A(1), 板A(2)] -> 切去板B -> 退 1 步到 depth=1 再 replace -> [首页(0), 板A(0), 板B(0)]
        const h2 = mountHistory([0, 0]);
        const r1 = h2.open("fullscreen");
        const r2 = h2.open("sheet");
        expect(h2.where()).toEqual({index: 3, depth: 2, length: 4});
        const calls2: boolean[] = [];
        h2.layers.leave((replace) => {
            calls2.push(replace);
            h2.navigate(true);
            r2();
            r1();
            h2.replaceCurrent(0);
            h2.navigate(false);
            h2.layers.reconcile();
        });
        h2.settle();
        expect(calls2).toEqual([true]);
        expect(h2.where()).toEqual({index: 2, depth: 0, length: 3});
        h2.back();
        expect(h2.where()).toEqual({index: 1, depth: 0, length: 3});

        // 0 层：直接走 push（replace=false）。
        const h0 = mountHistory([0, 0]);
        const calls0: boolean[] = [];
        h0.layers.leave((replace) => calls0.push(replace));
        expect(calls0).toEqual([false]);
    });
});
