/// <reference path="../types/sql.d.ts" />

import initSql from "../migrations/0001_init.sql" with {type: "text"};
import readerAndAuthorProfileSql from "../migrations/0002_reader_and_author_profile.sql" with {type: "text"};
import readingSyncSql from "../migrations/0003_reading_sync.sql" with {type: "text"};

export interface NovelsMigration {
    readonly id: string;
    readonly sql: string;
}

export const novelsMigrations: readonly NovelsMigration[] = [
    {id: "0001_init", sql: initSql},
    {id: "0002_reader_and_author_profile", sql: readerAndAuthorProfileSql},
    {id: "0003_reading_sync", sql: readingSyncSql},
];
