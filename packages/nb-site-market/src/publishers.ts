/**
 * 发布者名（`site.market` 输出 1）。名字占了就不释放。
 */

import type {Database} from "bun:sqlite";

import {isIdSegment, manifestFormat} from "@notnotype/nb-plugin-format/neurobook";
import type {NameAlertListResponse, Publisher, PublisherState} from "@notnotype/nb-site-market-contract";
import {MARKET_LIMITS, MARKET_RESERVED_PUBLISHERS, type NameAlertRule} from "@notnotype/nb-site-market-contract/constants";

import {MarketFailure} from "./errors";

export interface PublisherRow {
    readonly name: string;
    readonly owner_user_id: number;
    readonly state: PublisherState;
    readonly created_at: number;
}

export const publisherView = (row: PublisherRow): Publisher => ({name: row.name, state: row.state, createdAt: new Date(row.created_at).toISOString()});

export const readPublisher = (db: Database, name: string): PublisherRow | null =>
    db.query<PublisherRow, [string]>(`SELECT name, owner_user_id, state, created_at FROM publishers WHERE name = ?`).get(name);

export const publishersOf = (db: Database, userId: number): PublisherRow[] =>
    db.query<PublisherRow, [number]>(`SELECT name, owner_user_id, state, created_at FROM publishers WHERE owner_user_id = ? ORDER BY name`).all(userId);

/** 两个名字的编辑距离在 1 以内（相同也算）。 */
function withinOneEdit(left: string, right: string): boolean {
    if (Math.abs(left.length - right.length) > 1) return false;
    let at = 0;
    while (at < left.length && left[at] === right[at]) at += 1;
    const [skipLeft, skipRight] = left.length === right.length ? [1, 1] : left.length > right.length ? [1, 0] : [0, 1];
    return left.slice(at + skipLeft) === right.slice(at + skipRight);
}

function similarity(name: string, other: string): NameAlertRule | null {
    if (withinOneEdit(name, other)) return "edit";
    return name.replaceAll("-", "") === other.replaceAll("-", "") ? "hyphen" : null;
}

export function claimPublisher(db: Database, userId: number, name: string, nowMs: number): Publisher {
    if (name.length > MARKET_LIMITS.publisherNameMax || !isIdSegment(name)) throw new MarketFailure("bad_request", "invalid publisher name");
    if ((MARKET_RESERVED_PUBLISHERS as readonly string[]).includes(name) || manifestFormat.isReservedPublisher(name)) {
        throw new MarketFailure("publisher_taken", "this name is reserved");
    }
    db.transaction(() => {
        if (readPublisher(db, name) !== null) throw new MarketFailure("publisher_taken", "this name is taken");
        if (publishersOf(db, userId).length >= MARKET_LIMITS.publishersPerAccount) throw new MarketFailure("publisher_limit", "too many publisher names");
        const others = db.query<{name: string}, []>(`SELECT name FROM publishers`).all();
        db.query(`INSERT INTO publishers (name, owner_user_id, state, created_at) VALUES (?, ?, 'active', ?)`).run(name, userId, nowMs);
        for (const other of others) {
            const rule = similarity(name, other.name);
            if (rule !== null) {
                db.query(`INSERT INTO name_alerts (publisher, similar_to, rule, created_at) VALUES (?, ?, ?, ?)`).run(name, other.name, rule, nowMs);
            }
        }
    })();
    return publisherView({name, owner_user_id: userId, state: "active", created_at: nowMs});
}

export function listNameAlerts(db: Database): NameAlertListResponse {
    const rows = db
        .query<{publisher: string; similar_to: string; rule: NameAlertRule; created_at: number}, []>(
            `SELECT publisher, similar_to, rule, created_at FROM name_alerts ORDER BY id DESC`,
        )
        .all();
    return {items: rows.map((row) => ({publisher: row.publisher, similarTo: row.similar_to, rule: row.rule, createdAt: new Date(row.created_at).toISOString()}))};
}
