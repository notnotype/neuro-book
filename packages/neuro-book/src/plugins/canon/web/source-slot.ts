/**
 * 别的插件给 canon 界面供数的位子（章节目录的微摘、条目的伏笔计数）：只认最后登记的一个来源。界面看得见了才 `want`，来源据此开始
 * 读；来源晚到时补上这一次。
 */

import {shallowRef} from "vue";
import type {ShallowRef} from "vue";

export interface SourceSlot<S extends {want(): void}> {
    readonly source: ShallowRef<S | null>;
    want(): void;
    register(source: S): () => void;
}

export function createSourceSlot<S extends {want(): void}>(): SourceSlot<S> {
    // `shallowRef` 的返回类型是按参数类型分支的条件类型，S 还没定时算不出来；null 与来源都不是 ref，就是普通的 ShallowRef。
    const source = shallowRef(null) as ShallowRef<S | null>;
    let wanted = false;
    return {
        source,
        want() {
            wanted = true;
            source.value?.want();
        },
        register(next) {
            source.value = next;
            if (wanted) next.want();
            return () => {
                if (source.value === next) source.value = null;
            };
        },
    };
}
