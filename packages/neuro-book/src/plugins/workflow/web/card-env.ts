/**
 * 对话里的运行卡片要的窗口里的东西。卡片的组件由 `agent.toolCards` 的接收者在对话里挂载，拿不到入口的服务，所以入口激活时登记在这里，
 * 组件按需读（同 `canon/web/write-line-env.ts` 的做法）。没登记时按“看不到这次运行”处理：只写状态，没有图，也不能打开。
 */

import type {Ref} from "@vue/reactivity";

import type {WorkflowRunHandle} from "../shared/contracts";

export interface RunCardEnv {
    /** 窗口绑定的作品 id；没有绑定为 null。 */
    readonly project: string | null;
    /** 当前主画布已打开激活的运行标识；对话书签笺据此同步微抬高亮。 */
    readonly opened?: Readonly<Ref<{readonly run: string; readonly node: string | null} | null>>;
    track(run: string): WorkflowRunHandle;
    open(run: string, node: string | null): void;
}

let current: RunCardEnv | null = null;

/** 登记；返回撤销函数（入口停止时调用）。只认最后一次登记。 */
export function provideRunCardEnv(env: RunCardEnv): () => void {
    current = env;
    return () => {
        if (current === env) current = null;
    };
}

export const runCardEnv = (): RunCardEnv | null => current;
