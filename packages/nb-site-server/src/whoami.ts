/**
 * “问身份”的转接（ADR 0059 决策 5；w00053 t04 计划 3.2）：账号模块的实例给出 `whoami`，别的模块经 `ModuleContext.whoami`
 * 在进程内调同一个处理函数，不经 HTTP 栈（不另写请求日志、不伪造子应用的 `c.env`）。拆成两个进程时，同一个形状就是对
 * 问身份端点的 `fetch`。
 *
 * 转接属于 `serve` 的一次运行，不是模块级变量：进程里后建的运行不会盖掉先建的，运行结束后也不指着已关闭的实例。
 * 建模块时还没接上（实例是逐个建的），这时调用回 503 `unavailable`；`serve` 建完全部实例后接上，`close()` 之前断开，
 * 断开后同样回 503。请求只在受理之后才到，所以正常的请求总在接上之后。
 */

export type WhoamiHandler = (request: Request) => Promise<Response>;

export interface WhoamiBridge {
    /** 交给模块的函数：接上了就调账号模块的，否则回 503。 */
    readonly call: WhoamiHandler;
    connect(handler: WhoamiHandler): void;
    disconnect(): void;
}

/** 没接上时的回答：与账号模块“账号库不可读”同一种（`site.accounts` 输出 7、22），调用方都按 `unavailable` 处理。 */
function unavailable(): Response {
    return Response.json({error: {code: "unavailable"}}, {status: 503, headers: {"cache-control": "no-store"}});
}

export function createWhoamiBridge(): WhoamiBridge {
    let handler: WhoamiHandler | null = null;
    return {
        call: (request) => (handler === null ? Promise.resolve(unavailable()) : handler(request)),
        connect: (next) => {
            handler = next;
        },
        disconnect: () => {
            handler = null;
        },
    };
}

/** 一方派生会话调用桥与问身份桥遵循完全相同的连接/断开/503 unavailable 生命周期。 */
export const createFirstPartyBridge = createWhoamiBridge;
