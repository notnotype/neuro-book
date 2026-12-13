import {computed, ref} from "vue";

import {useAppContext, type FailureText} from "../app-context";
import type {ApiResult} from "../http/api";

/**
 * 一个写操作的状态：进行中、失败说明、登录过期。每个表单与每个操作区各用一份，互不影响。
 *
 * 写操作的 401 由这里就地处理（`http/api.ts` 的写调用不触发会话刷新）：`expired` 为真时界面给“重新登录”，
 * 表单输入原样保留。别的失败写进 `failure`，下一次 `run` 开始时清掉。
 */
export function useWrite() {
    const ctx = useAppContext();
    const pending = ref(false);
    const failure = ref<FailureText | null>(null);
    const expired = ref(false);

    async function run<T>(action: () => Promise<ApiResult<T>>): Promise<ApiResult<T>> {
        if (pending.value) throw new Error("a write is already running");
        pending.value = true;
        failure.value = null;
        expired.value = false;
        try {
            const result = await action();
            if (!result.ok) {
                const {failure: problem} = result;
                if (problem.kind === "code" && problem.code === "unauthenticated") expired.value = true;
                else if (problem.kind !== "aborted") failure.value = ctx.failureText(problem);
            }
            return result;
        } finally {
            pending.value = false;
        }
    }

    function clear(): void {
        failure.value = null;
        expired.value = false;
    }

    /** 重新登录后回到当前页：跳转由应用上下文统一做。 */
    function reauth(path: string): void {
        ctx.navigateExternal(ctx.loginUrl(path));
    }

    return {pending, failure, expired, hasProblem: computed(() => expired.value || failure.value !== null), run, clear, reauth};
}

export type WriteState = ReturnType<typeof useWrite>;
