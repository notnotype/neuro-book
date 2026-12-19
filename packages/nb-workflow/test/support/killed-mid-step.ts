/** 子进程：开一次运行，停在第一步中间不返回，等父进程强杀。参数是库文件路径。 */
import { openHost, pipeline } from "./pipeline";

const path = process.argv[2];
if (path === undefined) {
    throw new Error("missing database path");
}
const { runner } = openHost(path, {
    actions: {
        "gen.world@1": async () => {
            process.stdout.write("STARTED\n");
            // 定时器让进程活着；这一步只能被强杀打断。
            return await new Promise(() => setInterval(() => undefined, 60_000));
        },
    },
});
await runner.start(pipeline(), { idea: "x" });
