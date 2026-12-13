/**
 * 写设定的结果行要的两样窗口里的东西：窗口绑定的是哪本书、怎么打开条目与修订回执。结果行的组件由 `agent.toolCards` 的接收者在对话里挂载，
 * 拿不到入口的服务，所以入口激活时登记在这里，组件按需读（同 `feedback/web/draft-index.ts` 的做法）。
 *
 * 没登记时（入口还没激活、测试里没装）按“窗口没绑书、打不开”处理：名字只显示文字，不可点。
 */

export interface WriteLineEnv {
    /** 窗口绑定的书的项目 id；没有绑定为 `null`。每次问都读最新的。 */
    boundProject(): string | null;
    /** 打开条目页（命令 `nbook.canon.open-entry`）；窗口里没有命令服务时什么都不做。 */
    openEntry(id: string): void;
    /** 打开修订回执页（命令 `nbook.canon.open-receipt`）。 */
    openReceipt(revision: string): void;
}

let current: WriteLineEnv | null = null;

/** 登记；返回撤销函数（入口停止时调用）。只认最后一次登记。 */
export function provideWriteLineEnv(env: WriteLineEnv): () => void {
    current = env;
    return () => {
        if (current === env) current = null;
    };
}

export const writeLineEnv = (): WriteLineEnv | null => current;
