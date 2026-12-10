/**
 * 页面上列表之外的一份数据（报告页的按工具汇总与用量）：取数、丢掉先发后到的旧回答、卸载后作废，失败给一句原因。
 * 与 `useAdminList` 同一套规矩（那边的文件头），但这里没有分页与基准，换筛选或处置之后调 `reload` 再取。
 * 统一处理接管了的失败（会话没了）不显示，人会被带走。在 `setup` 里调用。
 */

import {useText} from "@notnotype/nb-ui/text-port";
import {onBeforeUnmount, shallowRef} from "vue";
import type {ShallowRef} from "vue";

import type {Result} from "../../http/core";
import {failureText} from "../../http/failure-text";
import type {FailureOwner} from "../../http/failure-text";

export interface LatestResult<Value> {
    /** 最近一次成功取回的；失败时留着上一次的，第一次取回来之前是 `undefined`。 */
    readonly value: Readonly<ShallowRef<Value | undefined>>;
    /** 最近一次取数失败的原因；成功或还在取时是 `undefined`。 */
    readonly error: Readonly<ShallowRef<string | undefined>>;
    reload(): Promise<void>;
}

export function useLatestResult<Value>(fetch: () => Promise<Result<Value>>, owner: FailureOwner): LatestResult<Value> {
    const port = useText();
    const value = shallowRef<Value>();
    const error = shallowRef<string>();
    let sequence = 0;

    async function reload(): Promise<void> {
        const mine = ++sequence;
        error.value = undefined;
        const result = await fetch();
        if (mine !== sequence) return;
        if (result.ok) {
            value.value = result.value;
            return;
        }
        if (result.failure.kind === "code" && result.failure.handled === true) return;
        error.value = port.t(failureText(owner, result.failure));
    }

    onBeforeUnmount(() => {
        sequence += 1;
    });

    return {value, error, reload};
}
