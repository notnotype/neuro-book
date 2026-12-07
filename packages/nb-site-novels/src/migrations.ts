/// <reference path="../types/sql.d.ts" />

import initSql from "../migrations/0001_init.sql" with {type: "text"};

export interface NovelsMigration {
    readonly id: string;
    readonly sql: string;
}

export const novelsMigrations: readonly NovelsMigration[] = [
    {id: "0001_init", sql: initSql},
];
