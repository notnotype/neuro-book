/**
 * 导入的预检与转换（`site.legacy-import` 输出 1 与去向表；w00037 t12 计划 3.1、3.3）。纯函数：读好的快照进来，问题与转换好的
 * 目标行出去。问题只查三种（用户名不合新规则、转小写后重名、有不导入的数据），别的“几乎不会发生”的情况不查（计划第 9 节）。
 *
 * 时间换成库的写法（`libDate`，`toISOString()`）：新库按文字比较时间（`codes.ts` 的 `usableCodeSql`），写法必须与库的一致。
 * 解析不了的时间在这里就抛 `RangeError`（`Date.parse` 得 NaN，`toISOString()` 拒绝），写事务还没开始。
 */

import {parseUsernameInput} from "@notnotype/nb-site-identity-contract";

import {placeholderEmail} from "../commands/create-admin";
import {libDate, libDateMs, type ImportedUserRow} from "../db/library-rows";
import type {LegacySnapshot, LegacyUser, SourceCounts} from "./snapshot";

/** 预检发现的问题。用户名类的带 id 与原样的用户名，给部署的人认人；不支持的数据带表名与行数。 */
export type PrecheckIssue =
    | {readonly kind: "username_invalid" | "username_duplicate"; readonly id: number; readonly username: string}
    | {readonly kind: "unsupported_data"; readonly field: "InviteCode" | "PassportIdentity"; readonly rows: number};

/** 一个账号要写的几张表的行。 */
export interface ImportUser {
    readonly row: ImportedUserRow;
    readonly profile: {
        readonly bio: string | null;
        readonly website: string | null;
        /** 库的写法，或 null。 */
        readonly lastLoginAt: string | null;
        readonly registrationCodeId: number | null;
    };
    /** null 是没有密码：不建密码登录方式的行。 */
    readonly passwordHash: string | null;
}

/** 一个注册码的行；时间是库的写法。 */
export interface ImportRegistrationCode {
    readonly id: number;
    readonly code: string;
    readonly maxUses: number | null;
    readonly usedCount: number;
    readonly expiresAt: string | null;
    readonly disabledAt: string | null;
    readonly note: string | null;
    readonly createdBy: number;
    readonly createdAt: string;
}

export interface ImportPlan {
    readonly users: readonly ImportUser[];
    readonly registrationCodes: readonly ImportRegistrationCode[];
}

export interface PrecheckResult {
    readonly issues: readonly PrecheckIssue[];
    /** 快照的条数（`readLegacySnapshot` 在旧表上数的），原样交给日志与写入后的核对。 */
    readonly counts: SourceCounts;
    /** 有问题时为 null。 */
    readonly plan: ImportPlan | null;
}

function legacyIso(text: string): string {
    return libDate(Date.parse(text));
}

function legacyIsoOrNull(text: string | null): string | null {
    return text === null ? null : legacyIso(text);
}

/** 旧站的资料字段缺省是空串（建表的 `DEFAULT ''`），新库里没有就是 NULL。 */
function emptyAsNull(text: string): string | null {
    return text === "" ? null : text;
}

export function precheckLegacy(snapshot: LegacySnapshot): PrecheckResult {
    const issues: PrecheckIssue[] = [];
    // 合规则的用户与小写的登录名；没有问题时就是全部用户。
    const valid: {readonly user: LegacyUser; readonly username: string}[] = [];
    for (const user of snapshot.users) {
        const username = parseUsernameInput(user.username);
        if (username === undefined) issues.push({kind: "username_invalid", id: user.id, username: user.username});
        else valid.push({user, username});
    }
    // 旧站登录按原样精确匹配，所以 `Bob` 与 `bob` 能并存；新站的登录名是小写、唯一。同组的每个人各报一条。
    const byLower = Map.groupBy(snapshot.users, (user) => user.username.toLowerCase());
    for (const group of byLower.values()) {
        if (group.length > 1) for (const user of group) issues.push({kind: "username_duplicate", id: user.id, username: user.username});
    }
    if (snapshot.inviteCodes > 0) issues.push({kind: "unsupported_data", field: "InviteCode", rows: snapshot.inviteCodes});
    if (snapshot.passportIdentities > 0) issues.push({kind: "unsupported_data", field: "PassportIdentity", rows: snapshot.passportIdentities});
    if (issues.length > 0) return {issues, counts: snapshot.sourceCounts, plan: null};

    const users = valid.map(({user, username}): ImportUser => {
        return {
            row: {
                id: user.id,
                username,
                displayUsername: user.username,
                name: user.displayName === "" ? user.username : user.displayName,
                email: placeholderEmail(user.id),
                role: user.role,
                image: emptyAsNull(user.avatarUrl),
                banned: user.status === "disabled",
                createdAtMs: libDateMs(legacyIso(user.createdAt)),
                updatedAtMs: libDateMs(legacyIso(user.updatedAt)),
            },
            profile: {
                bio: emptyAsNull(user.bio),
                website: emptyAsNull(user.websiteUrl),
                lastLoginAt: legacyIsoOrNull(user.lastLoginAt),
                registrationCodeId: user.registrationCodeId,
            },
            passwordHash: user.passwordHash === null || user.passwordHash === "" ? null : user.passwordHash,
        };
    });
    const registrationCodes = snapshot.registrationCodes.map(
        (code): ImportRegistrationCode => ({
            id: code.id,
            code: code.code,
            maxUses: code.maxUses,
            usedCount: code.usedCount,
            expiresAt: legacyIsoOrNull(code.expiresAt),
            disabledAt: legacyIsoOrNull(code.disabledAt),
            note: emptyAsNull(code.note),
            createdBy: code.createdById,
            createdAt: legacyIso(code.createdAt),
        }),
    );
    return {issues, counts: snapshot.sourceCounts, plan: {users, registrationCodes}};
}
