/**
 * 签名私钥：只在启动服务时读（`checkServe` 与 `create`），之后只在内存里。
 */

import {readFileSync} from "node:fs";

import type {PublicKey} from "@notnotype/nb-plugin-format/format";
import {publicKeyOfPrivate} from "@notnotype/nb-plugin-format/signature";

import type {MarketConfigProblem} from "./config";

export function readSigningKey(file: string): {readonly ok: true; readonly pem: string; readonly publicKey: PublicKey} | {readonly ok: false; readonly problem: MarketConfigProblem} {
    const failed = (problem: string) => ({ok: false as const, problem: {name: "NB_SITE_MARKET_SIGNING_KEY_FILE", problem}});
    let pem: string;
    try {
        pem = readFileSync(file, "utf8");
    } catch {
        return failed("unreadable");
    }
    try {
        return {ok: true, pem, publicKey: publicKeyOfPrivate(pem)};
    } catch {
        return failed("invalid");
    }
}
