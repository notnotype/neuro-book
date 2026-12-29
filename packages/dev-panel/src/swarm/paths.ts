import type {OwnershipPolicy} from "./types.js";

/**
 * 三档文件所有权路径解析与精确集合运算（裁定 3）：
 * 仅接受仓库相对精确文件路径（`a/b/c.ts`）或目录前缀（`a/b/**`），按路径段判定包含与交集。
 * 拒绝绝对路径、反斜杠、空段、`.`/`..`、裸 `**` 以及任何非末尾 `/**` 的通配字符。
 */

export type ParsedOwnershipPattern = {
    readonly raw: string;
    readonly isDirPrefix: boolean;
    readonly segments: readonly string[];
};

const FORBIDDEN_WILDCARD = /[*?[\]]/u;

export function parseOwnershipPattern(raw: string): {ok: true; pattern: ParsedOwnershipPattern} | {ok: false; reason: string} {
    if (typeof raw !== "string" || raw.length === 0) return {ok: false, reason: "路径不能为空"};
    if (raw.includes("\0")) return {ok: false, reason: "路径不能包含 NUL 字符"};
    if (raw.startsWith("/")) return {ok: false, reason: `禁止绝对路径：${raw}`};
    if (raw.includes("\\")) return {ok: false, reason: `必须使用 POSIX 正斜杠：${raw}`};
    if (raw === "**" || raw === "/**") return {ok: false, reason: "禁止裸通配符 **"};
    if (raw.endsWith("/")) return {ok: false, reason: `路径末尾不得带孤立斜杠（目录前缀请写 dir/**）：${raw}`};

    const isDirPrefix = raw.endsWith("/**");
    const body = isDirPrefix ? raw.slice(0, -3) : raw;
    if (body.length === 0) return {ok: false, reason: "禁止裸通配符 **"};
    if (FORBIDDEN_WILDCARD.test(body)) {
        return {ok: false, reason: `只允许精确路径或末尾 dir/**，禁止任意通配符：${raw}`};
    }

    const segments = body.split("/");
    for (const seg of segments) {
        if (seg === "") return {ok: false, reason: `路径包含空段（连续斜杠）：${raw}`};
        if (seg === "." || seg === "..") return {ok: false, reason: `路径禁止点段穿越：${raw}`};
        if (seg === ".git" || seg === "node_modules") return {ok: false, reason: `路径禁止指向受保护目录 ${seg}：${raw}`};
    }
    return {ok: true, pattern: {raw, isDirPrefix, segments}};
}

export function parseExactRepoPath(raw: string): {ok: true; pattern: ParsedOwnershipPattern} | {ok: false; reason: string} {
    const parsed = parseOwnershipPattern(raw);
    if (!parsed.ok) return parsed;
    if (parsed.pattern.isDirPrefix) {
        return {ok: false, reason: `此处要求精确文件路径，不允许目录前缀：${raw}`};
    }
    return parsed;
}

function segmentsEqual(a: readonly string[], b: readonly string[]): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
        if (a[i] !== b[i]) return false;
    }
    return true;
}

function isStrictPrefix(prefix: readonly string[], full: readonly string[]): boolean {
    if (prefix.length >= full.length) return false;
    for (let i = 0; i < prefix.length; i += 1) {
        if (prefix[i] !== full[i]) return false;
    }
    return true;
}

/**
 * 判断 `outer` 是否完整包含 `inner`（`inner ⊆ outer`）。
 * - 精确路径只包含与它完全相同的精确路径；
 * - 目录前缀 `a/b/**` 包含自身 `a/b/**`、任意子目录前缀 `a/b/c/**` 以及任意子文件 `a/b/...`。
 */
export function patternContains(outer: ParsedOwnershipPattern, inner: ParsedOwnershipPattern): boolean {
    if (!outer.isDirPrefix) {
        return !inner.isDirPrefix && segmentsEqual(outer.segments, inner.segments);
    }
    if (inner.isDirPrefix) {
        return segmentsEqual(outer.segments, inner.segments) || isStrictPrefix(outer.segments, inner.segments);
    }
    return isStrictPrefix(outer.segments, inner.segments);
}

/**
 * 判断两个所有权模式是否存在非空交集（`a ∩ b ≠ ∅`）。
 */
export function patternsOverlap(a: ParsedOwnershipPattern, b: ParsedOwnershipPattern): boolean {
    return patternContains(a, b) || patternContains(b, a);
}

export type OwnershipTierClass = "append_serialized" | "tier0_only" | "exclusive";

/**
 * 按三档所有权策略判定单条精确文件路径的归属档位。
 * 优先级：显式保留的 `append_serialized` > `tier0_only` > 业务 `exclusive`。
 */
export function classifyExactPath(
    exactPath: string,
    policy: OwnershipPolicy,
): {ok: true; tierClass: OwnershipTierClass; matchedRule: string | null} | {ok: false; reason: string} {
    const parsed = parseExactRepoPath(exactPath);
    if (!parsed.ok) return parsed;

    for (const rule of policy.appendSerializedPaths) {
        const ruleParsed = parseOwnershipPattern(rule.path);
        if (ruleParsed.ok && patternContains(ruleParsed.pattern, parsed.pattern)) {
            return {ok: true, tierClass: "append_serialized", matchedRule: rule.path};
        }
    }
    for (const tier0Rule of policy.tier0OnlyPaths) {
        const ruleParsed = parseOwnershipPattern(tier0Rule);
        if (ruleParsed.ok && patternContains(ruleParsed.pattern, parsed.pattern)) {
            return {ok: true, tierClass: "tier0_only", matchedRule: tier0Rule};
        }
    }
    return {ok: true, tierClass: "exclusive", matchedRule: null};
}

export type DiffBoundaryViolation = {
    path: string;
    code: "invalid_path" | "tier0_only_violation" | "append_serialized_direct_write" | "frozen_overlap_violation" | "outside_owned_paths";
    detail: string;
};

/**
 * 核对候选变更触及的完整路径清单（含新增、修改、删除与重命名两端）是否 100% 落在该节点合法写权限内。
 */
export function checkDiffAgainstOwnership(options: {
    nodeId: string;
    nodeTier: 0 | 1 | 2;
    ownedPaths: readonly string[];
    touchedFiles: readonly string[];
    policy: OwnershipPolicy;
    allowAppendSerializedDirectWrite?: boolean;
}): DiffBoundaryViolation[] {
    const violations: DiffBoundaryViolation[] = [];
    const parsedOwned: ParsedOwnershipPattern[] = [];
    for (const raw of options.ownedPaths) {
        const parsed = parseOwnershipPattern(raw);
        if (parsed.ok) parsedOwned.push(parsed.pattern);
    }

    // 算出被其他在制切片冻结并从本节点扣除的精确路径
    const frozenDeducted = new Map<string, string>();
    for (const grant of options.policy.frozenOverlapGrants ?? []) {
        if (grant.deductedFromNodeIds.includes(options.nodeId)) {
            for (const p of grant.paths) frozenDeducted.set(p, `${grant.sliceId}（${grant.holderNodeId}）`);
        }
    }
    // 算出本节点通过临时独占获得的精确路径
    const grantedToSelf = new Set<string>();
    for (const grant of options.policy.frozenOverlapGrants ?? []) {
        if (grant.holderNodeId === options.nodeId) {
            for (const p of grant.paths) grantedToSelf.add(p);
        }
    }

    for (const file of options.touchedFiles) {
        const parsedFile = parseExactRepoPath(file);
        if (!parsedFile.ok) {
            violations.push({path: file, code: "invalid_path", detail: parsedFile.reason});
            continue;
        }
        const classified = classifyExactPath(file, options.policy);
        if (!classified.ok) {
            violations.push({path: file, code: "invalid_path", detail: classified.reason});
            continue;
        }
        if (classified.tierClass === "append_serialized") {
            if (!options.allowAppendSerializedDirectWrite) {
                violations.push({
                    path: file,
                    code: "append_serialized_direct_write",
                    detail: `文件属于 append_serialized（${classified.matchedRule}），须提交结构化增量交由集成官串行合并`,
                });
            }
            continue;
        }
        if (classified.tierClass === "tier0_only" && options.nodeTier !== 0) {
            violations.push({
                path: file,
                code: "tier0_only_violation",
                detail: `文件属于 tier0_only（${classified.matchedRule}），Tier ${options.nodeTier} 节点禁止直接修改`,
            });
            continue;
        }
        const frozenHolder = frozenDeducted.get(file);
        if (frozenHolder !== undefined) {
            violations.push({
                path: file,
                code: "frozen_overlap_violation",
                detail: `文件已临时冻结归属 ${frozenHolder}，当前节点禁止写入`,
            });
            continue;
        }
        if (grantedToSelf.has(file)) continue;
        const inOwned = parsedOwned.some((owned) => patternContains(owned, parsedFile.pattern));
        if (!inOwned) {
            violations.push({
                path: file,
                code: "outside_owned_paths",
                detail: `文件超出节点 ${options.nodeId} 的 ownedPaths 白名单`,
            });
        }
    }

    return violations;
}
