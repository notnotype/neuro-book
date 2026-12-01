/**
 * 方言表（docs/specs/agent/permissions.md 的“命令与方言”）：第一版只有 `bash`。形状就是将来贡献点的形状。
 */

import {createBashDialect} from "./bash-dialect.js";
import type {CommandDialect} from "./bash-dialect.js";

export type Dialects = (id: string) => CommandDialect | undefined;

export const createDialects = (): Dialects => {
    const bash = createBashDialect();
    return (id) => (id === "bash" ? bash : undefined);
};
