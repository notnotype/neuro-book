/**
 * 因果景的枢纽（docs/specs/plot/causal-net.md 的“因果景的五个页签”）：主画布顶上五个页签，网图、伏笔轴、知情表、目标表、时间轴。
 *
 * 五样在 IDE 模式里各是一张编辑页；在因果景里合成一张（网图那一张），省掉左栏与开很多标签。命令照旧叫“打开知情表”，在景里就是
 * 换到那个页签。页面可能还没挂上（作者正看着别的页），所以要去的页签记在 `request` 里，页面挂上时取走。
 */

import {computed, shallowRef} from "vue";
import type {ComputedRef, ShallowRef} from "vue";

import type {CausalHubTab} from "../pages";

export interface CausalHubController {
    /** 窗口在因果景里。 */
    readonly hosted: ComputedRef<boolean>;
    /** 主画布页面挂着时此刻在前面的页签，页面写；页面不在屏幕上是 null。“全书剧情双视图”按它判断网图画没画着。 */
    readonly front: ShallowRef<CausalHubTab | null>;
    /** 要去的页签；页面取走后置回 null。 */
    readonly request: ShallowRef<CausalHubTab | null>;
    /** 在因果景里换到这个页签，返回真；不在景里什么也不做，返回假，由调用方照常打开单独的页。 */
    show(tab: CausalHubTab): boolean;
    /** 取走要去的页签。 */
    take(): CausalHubTab | null;
}

export function createCausalHub(options: {readonly hosted: () => boolean}): CausalHubController {
    const hosted = computed(options.hosted);
    const request = shallowRef<CausalHubTab | null>(null);
    const front = shallowRef<CausalHubTab | null>(null);
    return {
        hosted,
        front,
        request,
        show(tab) {
            if (!hosted.value) return false;
            request.value = tab;
            return true;
        },
        take() {
            const tab = request.value;
            request.value = null;
            return tab;
        },
    };
}

/**
 * 执行“打开待定与约束”命令时的场景路由（docs/specs/plot/causal-net.md 输出 33）：
 * 编排景没有编辑器标签栏，先通过现成的切换场景命令切到因果景再落到第六页签，避免独立页整页盖住编排舞台；
 * 因果景直接切第六页签；写作、设定景与 IDE 模式照常打开独立页。
 */
export async function openCausalDecisions<R extends {readonly ok: boolean}>(options: {
    readonly inArrangeScene: () => boolean;
    readonly selectCausalScene: () => Promise<R>;
    readonly openTable: () => Promise<R>;
}): Promise<R> {
    if (options.inArrangeScene()) {
        const switched = await options.selectCausalScene();
        if (!switched.ok) return switched;
    }
    return options.openTable();
}
