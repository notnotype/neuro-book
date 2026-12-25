/**
 * `@notnotype/nb-harness/kit/tools`：与应用无关的内置工具（docs/specs/agent/builtin-tools.md）。工具只经宿主给的 `SessionFiles` 读写
 * （docs/specs/harness/host-kit.md），不自己写盘；说明里属于宿主的事实由 `BuiltinToolTexts` 给。宿主补贡献 id、`provider` 与给模型的
 * 名字，再按自己的贡献机制交给内核。
 */

import {shownText} from "../files/index.js";
import {askDeclaration, askFormDeclaration, askTool} from "./ask.js";
import {hashlineDeclaration, hashlineTool, replaceDeclaration, replaceTool} from "./edit.js";
import {readDeclaration, readTool} from "./read.js";
import {globDeclaration, globTool, grepDeclaration, grepTool} from "./search.js";
import {shellDeclaration, shellTool} from "./shell.js";
import type {ShellAutoBackground, ShellBackground} from "./shell.js";
import type {SessionEditStores} from "./snapshot.js";
import type {BuiltinToolTexts, KitToolDeclaration, KitToolImplementation} from "./types.js";
import {writeDeclaration, writeTool} from "./write.js";

export {imageFormat, prepareImage} from "./image.js";
export type {ImageFormat, PreparedImage} from "./image.js";
export {previewEdit} from "./edit.js";
export {PREVIEW_FILE_BYTES, previewChanges} from "./preview.js";
export type {PreviewKind} from "./preview.js";
export {MAX_READ_LINES, READ_RETURNS, renderSnapshot, SNAPSHOT_MAX_BYTES} from "./read.js";
export type {ReadValue} from "./read.js";
export {runGlob, runGrep} from "./search.js";
export {SessionEditStores} from "./snapshot.js";
export type {SessionEdits} from "./snapshot.js";
export type {BuiltinToolTexts, KitToolDeclaration, KitToolImplementation} from "./types.js";
export type {AskAnswer, AskQuestion} from "./ask.js";
export type {BackgroundTarget, PreparedCommand, ShellAutoBackground, ShellBackground, ShellHandover, ShellOutcome} from "./shell.js";
export {DEFAULT_TIMEOUT_SECONDS} from "./shell.js";
export type {OutputSoFar} from "./output-capture.js";
export {capLine, capLines, headAndTail, LINE_BYTES, lineCount, OUTPUT_LIMIT, PART_BYTES, PART_LINES, WINDOW_BYTES, WINDOW_LINES} from "./shell-window.js";
export {OutputCapture, saveFullOutput} from "./output-capture.js";

export type BuiltinToolName = "read" | "write" | "edit" | "editReplace" | "grep" | "glob" | "shell" | "ask" | "askForm";

/** 声明：纯数据，宿主在清单里静态登记用。`shellBackground` 为真时 `shell` 多一个 `async`（宿主要同时给 `builtinTools` 后台的实现）。 */
export function builtinDeclarations(texts: BuiltinToolTexts, options: {readonly shellBackground?: boolean} = {}): Readonly<Record<BuiltinToolName, KitToolDeclaration>> {
    return {
        read: readDeclaration(texts.pathParameter),
        write: writeDeclaration(texts.pathParameter),
        edit: hashlineDeclaration(texts.editNote),
        editReplace: replaceDeclaration(texts.editNote),
        grep: grepDeclaration(texts.searchRoot ?? "资源地址"),
        glob: globDeclaration(texts.searchRoot ?? "资源地址"),
        shell: shellDeclaration(texts.shell, {background: options.shellBackground === true}),
        ask: askDeclaration,
        askForm: askFormDeclaration,
    };
}

/**
 * 失败结果的文字整段换成给模型看的写法（builtin-tools.md 输出 1，host-kit.md 输出 14）。各工具用全局地址拼的失败文字与原样拼进去的
 * 文件服务失败说明都在这一层换，不逐处改。成功结果不经这里：它们带文件正文，只在拼地址的地方各自换。`shell` 不套：它的失败结果带
 * 命令输出，只在拼地址替换的失败处单独换（`shell.ts`）。
 */
function presentingFailures(tool: KitToolImplementation): KitToolImplementation {
    return {
        ...tool,
        create: (context, services) => {
            const implementation = tool.create(context, services);
            return {
                execute: async (args, call) => {
                    const result = await implementation.execute(args, call);
                    return typeof result !== "string" && result.status === "error" ? {...result, text: shownText(services.files, result.text)} : result;
                },
                ...(implementation.dispose === undefined ? {} : {dispose: () => implementation.dispose!()}),
            };
        },
    };
}

/**
 * 实现：每次激活一套，行锚快照跟着这一代；审批预览与压缩后的放回要读同一份快照，由宿主建好 `stores` 传进来。
 * `shellBackground` 是 `shell` 转后台的实现，不给时 `async` 不生效。
 */
export function builtinTools(options: {readonly stores: SessionEditStores; readonly shellBackground?: ShellBackground; readonly shellAutoBackground?: ShellAutoBackground}): Readonly<Record<BuiltinToolName, KitToolImplementation>> {
    const {stores, shellBackground, shellAutoBackground} = options;
    return {
        read: presentingFailures(readTool(stores)),
        write: presentingFailures(writeTool(stores)),
        edit: presentingFailures(hashlineTool(stores)),
        editReplace: presentingFailures(replaceTool(stores)),
        grep: presentingFailures(grepTool),
        glob: presentingFailures(globTool),
        shell: shellTool(shellBackground, shellAutoBackground),
        // 两条贡献给模型的名字相同、实现相同，只有声明不同（有没有 form）。
        ask: askTool,
        askForm: askTool,
    };
}
