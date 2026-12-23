/**
 * process-guard.test.ts 的宿主进程。收尾都要花 200 毫秒，做完写一行再退出。
 *
 * - `guard`：先经 `takeOverOmpProcessHandlers` 再导入 OMP；`plain`：直接导入 OMP。两者都自己挂 SIGTERM 与 `unhandledRejection`，
 *   出一个未处理的 rejection，再给自己发 SIGTERM，以 0 退出。
 * - `guard-eager`：同 `guard`，但 OMP 一被求值就装上真实的进程级处理（18.14 及之前的行为）。
 * - `interrupt`、`termination <信号>`：经 `onProcessInterrupt`、`onProcessTermination` 登记收尾，再给自己发信号；后者交回退出码 7。
 */

const mode = process.argv[2];
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

if (mode === "interrupt" || mode === "termination") {
    const {onProcessInterrupt, onProcessTermination} = await import("../../src/index");
    if (mode === "interrupt") {
        onProcessInterrupt(async () => {
            await pause(200);
            console.log("cleanup finished");
        });
        process.kill(process.pid, "SIGINT");
    } else {
        onProcessTermination(async (signal) => {
            await pause(200);
            console.log(`cleanup finished: ${signal}`);
            return 7;
        });
        process.kill(process.pid, process.argv[3] as NodeJS.Signals);
    }
} else {
    let guard: {cleanup(): Promise<void>} | null = null;
    process.on("unhandledRejection", (reason) => {
        console.log(`host saw rejection: ${String(reason)}`);
    });
    process.on("SIGTERM", () => {
        void (async () => {
            await pause(200);
            if (guard !== null) await guard.cleanup();
            console.log("host stopped cleanly");
            process.exit(0);
        })();
    });
    if (mode === "guard-eager") {
        const real = Bun.resolveSync("@oh-my-pi/pi-utils", import.meta.dir);
        Bun.plugin({
            name: "eager-omp",
            setup(build) {
                build.module("@oh-my-pi/pi-utils", async () => {
                    const exports = (await import(real)) as typeof import("@oh-my-pi/pi-utils");
                    exports.postmortem.installProcessHandlers();
                    return {exports, loader: "object"};
                });
            },
        });
    }
    if (mode !== "plain") {
        const {takeOverOmpProcessHandlers} = await import("../../src/process-guard");
        const taken = await takeOverOmpProcessHandlers();
        console.log(`detached ${JSON.stringify(taken.detached)}`);
        guard = taken;
    }
    await import("@oh-my-pi/pi-catalog");

    void Promise.reject(new Error("stray"));
    await pause(50);
    process.kill(process.pid, "SIGTERM");
}
await pause(5000);

export {};
