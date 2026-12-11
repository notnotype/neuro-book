/**
 * 密钥扫描（`site.market` 输出 7）：只认格式固定、误报少的令牌。命中的版本进待批准，由管理员看；只记规则名与路径，不记内容。
 *
 * 规则取自 gitleaks（https://github.com/gitleaks/gitleaks ，MIT 许可）的 `config/gitleaks.toml` 里对应项，去掉了它的熵过滤。
 */

import {open, readdir} from "node:fs/promises";
import {join, relative} from "node:path";

const RULES: ReadonlyArray<{readonly name: string; readonly pattern: RegExp}> = [
    {name: "private-key", pattern: /-----BEGIN[ A-Z0-9_-]{0,100}PRIVATE KEY(?: BLOCK)?-----[\s\S]{64,}?KEY(?: BLOCK)?-----/u},
    {name: "github-token", pattern: /(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{36}|github_pat_[0-9A-Za-z_]{82}/u},
    {name: "npm-token", pattern: /\bnpm_[A-Za-z0-9]{36}\b/u},
    {name: "anthropic-key", pattern: /sk-ant-(?:api03|admin01)-[A-Za-z0-9_-]{93}AA/u},
    {name: "openai-key", pattern: /sk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{58,}|sk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}/u},
    {name: "aws-access-key", pattern: /\b(?:AKIA|ASIA)[A-Z2-7]{16}\b/u},
    {name: "google-api-key", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/u},
    {name: "slack-token", pattern: /\bxox[baprs]-[0-9]{10,13}-[0-9A-Za-z-]{10,}/u},
    {name: "stripe-live-key", pattern: /\b(?:sk|rk)_live_[0-9A-Za-z]{24,}\b/u},
];

/** 单个文件只看开头这么多。 */
const SCAN_BYTES = 1024 * 1024;

export interface SecretFinding {
    readonly rule: string;
    readonly path: string;
}

export async function scanSecrets(directory: string, limit: number): Promise<{readonly findings: SecretFinding[]; readonly more: number}> {
    const findings: SecretFinding[] = [];
    let more = 0;
    const entries = await readdir(directory, {withFileTypes: true, recursive: true});
    const files = entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).sort();
    const buffer = Buffer.alloc(SCAN_BYTES);
    for (const file of files) {
        const handle = await open(file, "r");
        let length: number;
        try {
            ({bytesRead: length} = await handle.read(buffer, 0, SCAN_BYTES, 0));
        } finally {
            await handle.close();
        }
        // 开头有 NUL 的当二进制，不扫。
        if (buffer.subarray(0, Math.min(length, 8192)).includes(0)) continue;
        const text = buffer.toString("utf8", 0, length);
        for (const rule of RULES) {
            if (!rule.pattern.test(text)) continue;
            if (findings.length < limit) findings.push({rule: rule.name, path: relative(directory, file)});
            else more += 1;
        }
    }
    return {findings, more};
}
