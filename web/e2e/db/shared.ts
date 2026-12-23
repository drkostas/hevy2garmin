/**
 * What playwright.db.config.ts and the specs in this folder both need to know.
 *
 * TEST_DATABASE_URL names a database these specs may write to. It is the same
 * variable the *.db.test.ts files read. The server under test gets this URL and
 * nothing else, so a developer's own database is never used by accident.
 */
export const DB_URL = process.env.TEST_DATABASE_URL ?? "";

/** The password of the server these specs start. It guards nothing real. */
export const DB_PASSWORD = "e2e-db-password";

/** Where the specs save their pictures, under the folder Playwright already ignores in git. */
export const PICTURES = "test-results/db/pictures";
