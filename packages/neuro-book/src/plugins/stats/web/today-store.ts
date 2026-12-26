/**
 * 状态栏“今日”的读数（docs/specs/stats/local.md 输出 18）：经只读接口的 `day` 读今天，全部作品的净增相加。服务端推来字数变了
 * （`dailyChanged`）、窗口拿到焦点、统计页重读之后读；另外每 `TODAY_REFRESH_MS` 读一次，跨午夜与断线期间漏掉的推送靠它补上；读不到就保留上一次的数（状态栏不写错误，统计页自己写读不到）。旧的读晚回来不覆盖新的。
 */

import {shallowRef} from "vue";
import type {Ref} from "vue";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {LocalDay} from "../shared/contracts";
import {dayWords} from "./dashboard";
import type {StatsReadRemote} from "./dashboard-store";

/** 没有推送时隔多久读一次。 */
export const TODAY_REFRESH_MS = 60_000;

export interface TodayStore {
    /** 今天全部作品的净增；今天还没有字数（没打开作品）或还没读到为 null。 */
    readonly added: Readonly<Ref<number | null>>;
    refresh(): void;
    dispose(): void;
}

export function createTodayStore(remote: StatsReadRemote, today: () => LocalDay, clock: RuntimeClock): TodayStore {
    const added = shallowRef<number | null>(null);
    let sequence = 0;
    let disposed = false;
    let cancel: (() => void) | undefined;

    const read = async (): Promise<void> => {
        sequence += 1;
        const mine = sequence;
        const day = today();
        const result = await remote.day({day});
        if (disposed || mine !== sequence || !result.ok) return;
        added.value = dayWords([result.value]).get(day)?.added ?? null;
    };

    const tick = (): void => {
        if (disposed) return;
        void read();
        cancel = clock.schedule(tick, TODAY_REFRESH_MS);
    };
    tick();

    return {
        added,
        refresh: () => {
            cancel?.();
            tick();
        },
        dispose: () => {
            disposed = true;
            cancel?.();
        },
    };
}
