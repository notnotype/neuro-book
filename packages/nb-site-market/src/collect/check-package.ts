/**
 * 下载并检查一个包（`site.market` 输出 6、7）：核对 sha256、解包、按安装时同一套代码读清单、扫密钥。包是不可信输入，所以
 * 在单独的子进程里做（`worker.ts`）。
 */

import {join} from "node:path";

import {PackageInvalidError, unpackPackage} from "@notnotype/nb-plugin-format/archive";
import {download, DOWNLOAD_LIMITS} from "@notnotype/nb-plugin-format/fetch";
import {catalogProblemsIn, installedManifest, manifestMismatch, missingEntries} from "@notnotype/nb-plugin-format/manifest-file";
import {manifestFormat} from "@notnotype/nb-plugin-format/neurobook";
import {MARKET_LIMITS} from "@notnotype/nb-site-market-contract/constants";

import {classifyDownload, failed} from "./classify";
import {createMarketFetch} from "./egress";
import {clip, MAX_FINDINGS, type CheckRequest, type CheckResult} from "./protocol";
import {scanSecrets} from "./secrets";

export async function checkPackage(request: CheckRequest): Promise<CheckResult> {
    const egress = createMarketFetch(request.testGithub);
    const result = await download(request.url, {
        fetch: egress.fetch,
        mirrors: [],
        limit: MARKET_LIMITS.packageMaxBytes,
        sha256: request.sha256,
        trust: "remote",
        timeoutMs: DOWNLOAD_LIMITS.packageTimeoutMs,
    });
    if (!result.ok) return classifyDownload(result, egress.blockedHost());
    if (result.bytes.length !== request.size) return failed("source-invalid", "包的字节数与包说明不一致");
    const directory = join(request.workDir, "pkg");
    try {
        await unpackPackage(result.bytes, directory);
    } catch (error) {
        if (error instanceof PackageInvalidError) return failed("source-invalid", clip(error.message));
        throw error;
    }
    const read = await installedManifest(directory, manifestFormat);
    if (!read.ok) return failed("source-invalid", clip(read.detail));
    const mismatch = manifestMismatch("包说明", request, read.manifest);
    if (mismatch !== null) return failed("source-invalid", clip(mismatch));
    const missing = await missingEntries(directory, read.manifest);
    if (missing.length > 0) return failed("source-invalid", clip(`清单列出的入口文件不在包里：${missing.join("、")}`));
    const catalogs = await catalogProblemsIn(directory, read.manifest);
    if (catalogs.length > 0) return failed("source-invalid", clip(catalogs[0]!));
    const {findings, more} = await scanSecrets(directory, MAX_FINDINGS);
    const listed = findings.map((finding) => ({rule: finding.rule, path: clip(finding.path)}));
    return {kind: "passed", findings: more > 0 ? [...listed, {rule: "more", path: `另有 ${String(more)} 处`}] : listed};
}
