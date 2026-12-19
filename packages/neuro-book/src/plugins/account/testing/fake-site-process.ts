/**
 * 假官方站的独立进程（给 e2e 用：Playwright 在 Node 里跑，假站点用 Bun 的 HTTP 服务与 jose 签名，所以由 e2e 另起一个 Bun 进程）。
 * 授权端点自动批准：真实的浏览器打开授权地址，被带回产品服务端的回调地址，走完整的登录流程。启动后在标准输出写一行 `FAKE-SITE <origin>`，
 * 标准输入收到一行 `stop` 就退出。只给测试用。
 */

import {FakeSite} from "./fake-site";

const site = new FakeSite();
site.autoApprove = true;
await site.start();
console.log(`FAKE-SITE ${site.origin}`);

const reader = Bun.stdin.stream().getReader();
const decoder = new TextDecoder();
for (;;) {
    const {done, value} = await reader.read();
    if (done || decoder.decode(value).includes("stop")) break;
}
site.stop();
process.exit(0);
