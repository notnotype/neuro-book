/** 收录流水线单测的场地：真库、真子进程、本机的假 GitHub、手动时钟。账号 1 占了发布者名 `acme`。 */

import {rm} from "node:fs/promises";
import {join} from "node:path";

import type {AuthenticatedUser} from "@notnotype/nb-site-bff";

import {Checker, type CheckerDeps} from "../collect/checker";
import {claimPublisher} from "../publishers";
import {registerPlugin} from "../registration";
import type {Review} from "../review";
import {openMarketDb} from "./db";
import {FakeGithub} from "./github";

export const HOUR = 3_600_000;
export const POLL = 10 * 60_000;

export async function collectKit(tmpDir: string, overrides: Partial<CheckerDeps> = {}) {
    const db = openMarketDb();
    const github = new FakeGithub();
    let now = Date.UTC(2026, 11, 1);
    let published = 0;
    const clock = {now: () => now};
    const deps: CheckerDeps = {
        db,
        clock,
        log: {info: () => {}, warn: () => {}, error: () => {}},
        pollMs: POLL,
        tmpDir: join(tmpDir, "work"),
        workerCommand: () => [process.execPath, join(import.meta.dir, "worker-entry.ts")],
        testGithub: github.url,
        publish: () => {
            published += 1;
        },
        ...overrides,
    };
    claimPublisher(db, 1, "acme", now);
    db.query(`INSERT INTO bff_sessions (session_hash, user_id, grant_id, last_checked_at, created_at, expires_at) VALUES ('admin-session', 9, 'grant', 0, 0, ?)`).run(now + 365 * 24 * HOUR);
    const admin: AuthenticatedUser = {sessionHash: "admin-session", grantId: "grant", userId: 9, username: "root", displayName: "Root", role: "admin", checkedMonoMs: 0};
    let checker = new Checker(deps);

    return {
        db,
        github,
        clock,
        deps,
        get checker() {
            return checker;
        },
        get published() {
            return published;
        },
        advance(ms: number): void {
            now += ms;
        },
        /** 停掉现在的检查器、换一个新的，像进程重启。 */
        async restart(): Promise<void> {
            await checker.close();
            checker = new Checker(deps);
        },
        register(id: string, repository: string): void {
            registerPlugin(db, 1, {id, repository}, now);
        },
        async check(id: string): Promise<void> {
            checker.request(id);
            await checker.idle();
        },
        review(): Review {
            return {db, admin: {...admin, checkedMonoMs: performance.now()}, now};
        },
        versions(id: string): Record<string, string> {
            const rows = db.query<{version: string; state: string; pending_reasons: string}, [string]>(`SELECT version, state, pending_reasons FROM versions WHERE plugin_id = ?`).all(id);
            return Object.fromEntries(rows.map((row) => [row.version, row.state === "pending" ? `pending ${(JSON.parse(row.pending_reasons) as string[]).join(",")}` : row.state]));
        },
        async close(): Promise<void> {
            await checker.close();
            github.stop();
            db.close();
            await rm(join(tmpDir, "work"), {recursive: true, force: true});
        },
    };
}
