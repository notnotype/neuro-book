/**
 * process-guard.test.ts 的宿主进程。收尾都要花 200 毫秒，做完写一行再退出。
 *
 * - `guard`：先经 `takeOverOmpProcessHandlers` 再导入 OMP；`plain`：直接导入 OMP。两者都自己挂 SIGTERM 与 `unhandledRejection`，
 *   出一个未处理的 rejection，再给自己发 SIGTERM，以 0 退出。
 * - `guard-eager`：同 `guard`，但 OMP 一被求值就装上真实的进程级处理（18.14 及之前的行为）。
 * - `sqlite`：先经 `takeOverOmpProcessHandlers`，再开宿主自己的 WAL 库，然后经 OMP 开它的库；写一笔、关掉宿主的库，报告 WAL 文件还在不在。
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
} else if (mode === "sqlite") {
    const [{Database}, {existsSync}, {join}, {takeOverOmpProcessHandlers}] = await Promise.all([import("bun:sqlite"), import("node:fs"), import("node:path"), import("../../src/process-guard")]);
    await takeOverOmpProcessHandlers();
    const directory = process.argv[3]!;
    const path = join(directory, "host.sqlite");
    const host = new Database(path, {create: true});
    host.run("PRAGMA journal_mode = WAL");
    host.run("CREATE TABLE notes (text TEXT)");
    const {openSqliteDatabaseSync} = await import("@oh-my-pi/pi-utils/sqlite");
    const omp = openSqliteDatabaseSync(join(directory, "omp.sqlite"), (db) => db);
    host.run("INSERT INTO notes VALUES ('x')");
    host.close();
    omp.close();
    console.log(`wal left: ${String(existsSync(`${path}-wal`))}`);
    process.exit(0);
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
