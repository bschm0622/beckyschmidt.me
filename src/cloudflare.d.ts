// Minimal types for the Worker bindings the site uses. Wrangler's generated runtime types
// (`wrangler types`) clash with the DOM lib the rest of the site compiles against.
declare module "cloudflare:workers" {
    /** WDS_DB, CP_DB, CSG_DB, FMFB_DB and QTC_DB are welldesignedsites', CEO Paycheck's, Cosmetology School Guide's, Find Montessori Floor Beds' and Quick Tip Calculator's analytics databases, read by /admin. */
    export const env: { DB: D1Database; WDS_DB: D1Database; CP_DB: D1Database; CSG_DB: D1Database; FMFB_DB: D1Database; QTC_DB: D1Database };
    /** Keeps the request's Worker alive until `promise` settles, after the response has gone out. */
    export function waitUntil(promise: Promise<unknown>): void;
}

interface D1PreparedStatement {
    bind(...values: unknown[]): D1PreparedStatement;
    first<T = Record<string, unknown>>(): Promise<T | null>;
    all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
    run(): Promise<unknown>;
}

interface D1Database {
    prepare(query: string): D1PreparedStatement;
    batch(statements: D1PreparedStatement[]): Promise<unknown[]>;
}
