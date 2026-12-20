/**
 * `nbook` 的输出约定（docs/specs/runtime/cli.md 的“输出与退出码”）：结果写标准输出，提示与诊断写标准错误；`--json` 时
 * 标准输出只有一个 JSON 对象，成功 `{ok: true, ...}`，失败 `{ok: false, code, message, ...}`，`message` 是英文。退出码 0 成功、1 失败、
 * 2 用法错误；`start` 运行服务端时透传服务端的退出码。
 */

/** 失败的说明：`zh` 写给终端前的人，`en` 是 `--json` 里的开发诊断。 */
export interface CliText {
    readonly zh: string;
    readonly en: string;
}

/** 说明来自别处、只有一份时用它（工具交回的文字、插件平台给的原因）。 */
export const asGiven = (text: string): CliText => ({zh: text, en: text});

/** 命令以失败结束：`code` 是给脚本与 Agent 分支用的稳定名称；`text` 给人看，`message` 是英文的开发诊断，进 `--json`。 */
export class CliFailure extends Error {
    readonly text: string;

    constructor(
        readonly code: string,
        text: CliText,
        readonly exitCode: 1 | 2 = 1,
        readonly fields: Readonly<Record<string, unknown>> = {},
    ) {
        super(text.en);
        this.text = text.zh;
        this.name = "CliFailure";
    }
}

/**
 * 命令开始之前就产生的警告（例如 `install-lock-failed`，`install-use.ts`）：命令各自建自己的 `Output`，没法逐个传进去，所以建的时候
 * 从这里取一份起头，`--json` 的结果对象照样带 `warnings`。标准错误只在记录的这一刻写一次。
 */
const startupWarnings: Array<Record<string, unknown>> = [];

export function recordStartupWarning(code: string, text: string, fields: Readonly<Record<string, unknown>> = {}, err: (text: string) => void = (line) => void process.stderr.write(line)): void {
    startupWarnings.push({code, ...fields});
    err(`警告：${text}\n`);
}

export interface Output {
    readonly json: boolean;
    /** 命令的结果：文本模式写 `text`，`--json` 时写 `{ok: true, ...value}`。 */
    result(text: string, value: Readonly<Record<string, unknown>>): void;
    /** 给人看的提示，写标准错误；`--json` 时也写，标准输出不受影响。 */
    hint(text: string): void;
    /**
     * 不影响结果的警告：写标准错误，并记下来；`--json` 的结果对象随后带 `warnings: [{code, ...fields}]`（只在有警告时才有这个字段），
     * 脚本与 Agent 不必读标准错误。码是接口，`text` 不是。
     */
    warn(code: string, text: string, fields?: Readonly<Record<string, unknown>>): void;
    failure(failure: CliFailure): void;
}

export function createOutput(json: boolean, write: {readonly out: (text: string) => void; readonly err: (text: string) => void} = {out: (text) => void process.stdout.write(text), err: (text) => void process.stderr.write(text)}): Output {
    const warnings: Array<Record<string, unknown>> = [...startupWarnings];
    return {
        json,
        result: (text, value) => write.out(json ? `${JSON.stringify({ok: true, ...value, ...(warnings.length === 0 ? {} : {warnings})})}\n` : `${text}\n`),
        hint: (text) => write.err(`${text}\n`),
        warn: (code, text, fields = {}) => {
            warnings.push({code, ...fields});
            write.err(`警告：${text}\n`);
        },
        failure: (failure) => {
            if (json) write.out(`${JSON.stringify({ok: false, code: failure.code, message: failure.message, ...failure.fields})}\n`);
            else write.err(`nbook：${failure.text}\n`);
        },
    };
}
