/** 检查子进程的主体：读一行请求，写一行结果。父进程退出或要它停时标准输入关闭，它随即结束，不会留在后台。 */

import {writeFileSync} from "node:fs";

import {checkPackage} from "./check-package";
import type {CheckRequest} from "./protocol";

export async function runCheckWorker(): Promise<number> {
    try {
        // 容器内存不够时让内核先结束这个进程，而不是服务进程。
        writeFileSync("/proc/self/oom_score_adj", "1000");
    } catch {
        // 不是 Linux 或没有权限：父进程仍按内存占用结束它。
    }
    const reader = Bun.stdin.stream().getReader();
    const decoder = new TextDecoder();
    let input = "";
    while (!input.includes("\n")) {
        const {done, value} = await reader.read();
        if (done) return 1;
        input += decoder.decode(value, {stream: true});
    }
    void (async () => {
        while (!(await reader.read()).done) {
            // 请求之后没有别的内容，只等关闭。
        }
        process.exit(1);
    })();
    const result = await checkPackage(JSON.parse(input.slice(0, input.indexOf("\n"))) as CheckRequest);
    await Bun.write(Bun.stdout, `\n${JSON.stringify(result)}\n`);
    process.exit(0);
}
