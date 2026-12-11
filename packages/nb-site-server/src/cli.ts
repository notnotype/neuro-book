/**
 * 命令行 `nb-site`：按传入的模块列表登记子命令、运行一个，由结果算出退出码（`site.operations` 的输入一节、失败表）。
 * 产品入口 `main.ts` 传两个真模块；拆成两个进程时各传一个；测试的入口 `testing/fixture-main.ts` 传夹具模块。
 *
 * 退出码只在这里算：命令的结果带 `failure` 时把它写到标准错误、得 1；请求之外出过致命错误（`lifecycle.failed`）或命令抛出了
 * 异常也得 1，这时标准错误上补一行 `internal`（`site.operations` 输出 10：以非零码结束的命令都有一行），原因在日志的
 * `process.fatal` 里；其余得 0。commander 自己的用法错误与 `--help` 照它的缺省直接退出（错误得 1），不属于公开输出。
 */

import {Command, Option} from "commander";

import {backup} from "./commands/backup";
import {migrate} from "./commands/migrate";
import {runModuleCommand} from "./commands/module-command";
import {SUCCEEDED, type CommandResult} from "./commands/prepare";
import {serve} from "./commands/serve";
import {MODULE_NAME} from "./db/open";
import {installProcessLifecycle} from "./lifecycle";
import {createLogger, errorType, writeFailure, writeStderr, writeStdout} from "./log";
import {commandPath, type CommandFailure, type SiteModule} from "./module";
import {runWorker, WORKER_ARGUMENT} from "./worker";

/** 入口自己的子命令；模块的命令不能与它们同名。 */
const ENTRY_COMMANDS = new Set(["serve", "migrate", "backup"]);

const INTERNAL: CommandFailure = {code: "internal", message: "internal error, see the process.fatal log line"};

/** 模块列表的形状是程序写死的，不合格是程序错误，直接抛出。 */
function checkModules(modules: readonly SiteModule[]): void {
    const names = new Set<string>();
    const commands = new Set(ENTRY_COMMANDS);
    const groups = new Set<string>();
    const grouped = new Set<string>();
    for (const module of modules) {
        if (!MODULE_NAME.test(module.name)) throw new Error(`invalid module name: ${JSON.stringify(module.name)}`);
        if (names.has(module.name)) throw new Error(`module ${module.name} is listed twice`);
        names.add(module.name);
        for (const command of module.commands ?? []) {
            const full = commandPath(command);
            const clash = command.group === undefined ? commands.has(command.name) || groups.has(command.name) : commands.has(command.group) || grouped.has(full);
            if (clash) throw new Error(`command ${full} of module ${module.name} clashes with another command`);
            if (command.group === undefined) commands.add(command.name);
            else {
                groups.add(command.group);
                grouped.add(full);
            }
            const declared = [...(command.arguments ?? []), ...(command.options ?? [])].map((item) => item.name).concat(command.flags ?? []);
            if (new Set(declared).size !== declared.length) throw new Error(`command ${full} of module ${module.name} declares a name twice`);
        }
    }
}

export async function runCli(argv: readonly string[], modules: readonly SiteModule[]): Promise<number> {
    // 在 runCli 里分流而不在 `main.ts`：测试入口与产品入口走同一条路径。
    if (argv[0] === WORKER_ARGUMENT) return await runWorker(modules, argv[1], argv[2]);
    const log = createLogger(writeStdout);
    // 在解析命令之前装上：配置校验与迁移期间收到的信号也要记下（`lifecycle.ts`）。
    const lifecycle = installProcessLifecycle(log);
    try {
        checkModules(modules);
        let result: CommandResult = SUCCEEDED;
        const program = new Command("nb-site").description("NeuroBook official site server: serve, migrate and back up the site's data directory");
        program
            .command("serve")
            .description("check the configuration, run pending migrations, then serve HTTP until SIGTERM or SIGINT")
            .action(async () => {
                result = await serve(process.env, modules, log, lifecycle);
            });
        program
            .command("migrate")
            .description("check the configuration and run pending migrations, then exit")
            .action(async () => {
                result = await migrate(process.env, modules, log, lifecycle);
            });
        program
            .command("backup")
            .description("write a consistent copy of every module database into the data directory's backups/, then prune old copies")
            .action(async () => {
                result = await backup(process.env, modules, log, lifecycle);
            });
        const groups = new Map<string, Command>();
        const parentOf = (group: string | undefined): Command => {
            if (group === undefined) return program;
            let parent = groups.get(group);
            if (parent === undefined) {
                parent = program.command(group).description(`${group} commands`);
                groups.set(group, parent);
            }
            return parent;
        };
        for (const module of modules) {
            for (const command of module.commands ?? []) {
                const sub = parentOf(command.group).command(command.name).description(command.description);
                const declared = command.arguments ?? [];
                for (const argument of declared) sub.argument(argument.required ? `<${argument.name}>` : `[${argument.name}]`);
                const options = (command.options ?? []).map((option) => {
                    const built = new Option(`--${option.name} <value>`).makeOptionMandatory(option.required);
                    sub.addOption(built);
                    // commander 把 `--public-key` 存成 `publicKey`；模块按声明的名字取。
                    return {name: option.name, key: built.attributeName()};
                });
                const flags = (command.flags ?? []).map((name) => {
                    const built = new Option(`--${name}`);
                    sub.addOption(built);
                    return {name, key: built.attributeName()};
                });
                sub.action(async (...values: unknown[]) => {
                    // commander 把位置参数按声明的顺序放在最前面，随后是选项对象与命令对象。
                    const given = values[declared.length] as Readonly<Record<string, string | true | undefined>>;
                    const args = Object.fromEntries([
                        ...declared.map((argument, index) => [argument.name, values[index] as string | undefined]),
                        ...options.map((option) => [option.name, given[option.key] as string | undefined]),
                        ...flags.map((flag) => [flag.name, given[flag.key] === true ? "true" : undefined]),
                    ]);
                    result = await runModuleCommand(process.env, module, command, args, log, lifecycle);
                });
            }
        }
        await program.parseAsync([...argv], {from: "user"});
        if (result.failure !== undefined) {
            writeFailure(writeStderr, result.failure);
            return 1;
        }
        if (lifecycle.failed) {
            writeFailure(writeStderr, INTERNAL);
            return 1;
        }
        return 0;
    } catch (error) {
        // 命令抛出的（不是预料之中的失败）：日志里一行只有错误类型的 process.fatal，标准错误上一行 internal；
        // 收口已由各命令的 finally 做完。
        log.error("process.fatal", "command threw", {errorType: errorType(error)});
        writeFailure(writeStderr, INTERNAL);
        return 1;
    } finally {
        lifecycle.dispose();
    }
}
