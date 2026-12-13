/// <reference path="../types/sql.d.ts" />

import initSql from "../migrations/0001_init.sql" with {type: "text"};
import catalogSql from "../migrations/0002_catalog.sql" with {type: "text"};

export interface MarketMigration {
    readonly id: string;
    readonly sql: string;
}

export const marketMigrations: readonly MarketMigration[] = [
    {id: "0001_init", sql: initSql},
    {id: "0002_catalog", sql: catalogSql},
];
