/**
 * 因果网图跑 elkjs 的 Worker（w00039 t54 第 24 轮）：霜钟录 1531 拍排一次要一秒多，放在主线程会把页面卡住。
 * 收 `{id, graph}`，回 `{id, graph, ms}` 或 `{id, error}`；一次只排一张图，排队由 Worker 的消息队列保证。
 *
 * elkjs 只有 CommonJS 与 UMD 两种包。开发服务关了依赖发现、预构建清单里没有它（`vite.config.ts` 的 `optimizeDeps`），
 * 所以开发时按原文件给：UMD 在 Worker 里走“挂到 self 上”那一支，默认导出是空的；生产构建经 CommonJS 转换时走默认导出。
 * 两种都接，正式实现应把 `elkjs/lib/elk.bundled.js` 加进预构建清单，再只留默认导出。
 */
import type {ElkNode} from "elkjs/lib/elk-api";
import * as elkModule from "elkjs/lib/elk.bundled.js";

type ElkConstructor = typeof elkModule.default;

interface ElkRequest {
    readonly id: number;
    readonly graph: ElkNode;
}

const Elk: ElkConstructor = (elkModule as {default?: ElkConstructor}).default ?? (self as unknown as {ELK: ElkConstructor}).ELK;
// 先建实例再挂监听：elkjs 建实例时会把自己的分发函数挂到 self.onmessage 上（它也能当 Worker 脚本用），要盖掉它
const elk = new Elk();

self.onmessage = (event: MessageEvent<ElkRequest>) => {
    const {id, graph} = event.data;
    const t0 = performance.now();
    elk.layout(graph).then(
        (result) => self.postMessage({id, graph: result, ms: performance.now() - t0}),
        (error: unknown) => self.postMessage({id, error: error instanceof Error ? error.message : String(error)}),
    );
};
