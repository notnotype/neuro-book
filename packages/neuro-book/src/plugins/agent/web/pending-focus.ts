/**
 * 命令把消息视图带到前面之后要给输入框焦点，而视图可能还在异步加载（右栏此前收着、刚从没有对话的场景切过来）：没有画着的对话时记下
 * 这一次，等对话挂上再给。只给一次；过了时限就作废，免得用户后来自己打开视图时被抢走焦点。
 */

export interface FocusHandle {
    revealAndFocus?(): void;
}

export interface PendingFocus {
    /** 现在就给，或者等挂上再给。 */
    request(): void;
    /** 一个对话挂上了。 */
    mounted(handle: FocusHandle): void;
}

export function createPendingFocus(options: {
    readonly current: () => FocusHandle | undefined;
    /** 过了时限调用；交回取消。 */
    readonly expire: (run: () => void) => () => void;
}): PendingFocus {
    let cancel: (() => void) | null = null;
    const clear = (): void => {
        cancel?.();
        cancel = null;
    };
    return {
        request() {
            clear();
            const handle = options.current();
            if (handle?.revealAndFocus !== undefined) {
                handle.revealAndFocus();
                return;
            }
            cancel = options.expire(() => (cancel = null));
        },
        mounted(handle) {
            if (cancel === null || handle.revealAndFocus === undefined) return;
            clear();
            handle.revealAndFocus();
        },
    };
}
