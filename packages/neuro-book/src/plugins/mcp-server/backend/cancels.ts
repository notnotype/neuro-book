/**
 * 旧协议（2025 各版）的取消配对（docs/specs/agent/mcp-server.md 输出 11）。旧协议里取消是另一个 POST，原来那条流不断开，无状态的服务端
 * 又是每个请求一个实例，SDK 自己配不上。`initialize` 的应答给一个随机的 `Mcp-Session-Id`，客户端会在之后每个请求上带着它，据此加请求号
 * 找到在途的调用。服务端不记这个头发给过谁，也不验证：重启之后客户端手里旧的照样能配对。
 */

export const SESSION_HEADER = "mcp-session-id";

type RequestId = string | number;

export class LegacyCancels {
    /** 同一个头、同一个请求号也可能有两次在途（客户端一批里发了同号的），都取消。 */
    readonly #active = new Map<string, Set<AbortController>>();

    /** 登记一次在途的调用；没有头的不登记：各家的请求号都从小整数开始，把“没有头”当一个键会取消到别人的调用。 */
    track(session: string | null, id: RequestId, controller: AbortController): () => void {
        if (session === null) return () => undefined;
        const key = keyOf(session, id);
        const set = this.#active.get(key) ?? new Set();
        this.#active.set(key, set.add(controller));
        return () => {
            set.delete(controller);
            if (set.size === 0 && this.#active.get(key) === set) this.#active.delete(key);
        };
    }

    cancel(session: string | null, id: RequestId | undefined): void {
        if (session === null || id === undefined) return;
        for (const controller of this.#active.get(keyOf(session, id)) ?? []) controller.abort();
    }

    /** 在途的登记数（测试用：都结束后应当为 0）。 */
    get size(): number {
        return this.#active.size;
    }
}

/** 请求号 `1` 与 `"1"` 不是同一个。 */
const keyOf = (session: string, id: RequestId): string => JSON.stringify([session, id]);
