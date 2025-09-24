const { Pool } = require('pg');

let pool;

function getPool() {
    if (!pool) {
        if (!process.env.DATABASE_URL) {
            throw new Error('DATABASE_URL environment variable is not set.');
        }
        pool = new Pool({
            connectionString: process.env.DATABASE_URL,
        });
    }
    return pool;
}

const createTables = async () => {
    const client = await getPool().connect();
    try {
        await client.query('BEGIN');
        // Create tables if they don't exist
        await client.query(`
            CREATE TABLE IF NOT EXISTS nodes (
                id SERIAL PRIMARY KEY,
                name VARCHAR(255) UNIQUE NOT NULL,
                url VARCHAR(255) NOT NULL,
                username VARCHAR(255) NOT NULL,
                password VARCHAR(255) NOT NULL,
                "inboundId" INT NOT NULL,
                status VARCHAR(50),
                created_at TIMESTAMPTZ DEFAULT NOW()
            );
        `);
        await client.query(`
            CREATE TABLE IF NOT EXISTS codes (
                id SERIAL PRIMARY KEY,
                code VARCHAR(255) UNIQUE NOT NULL,
                plan_type VARCHAR(50) NOT NULL,
                status VARCHAR(50) DEFAULT 'unused' NOT NULL,
                used_by VARCHAR(255),
                expiry_time TIMESTAMPTZ,
                created_at TIMESTAMPTZ DEFAULT NOW()
            );
        `);
        await client.query(`
            CREATE TABLE IF NOT EXISTS users (
                id SERIAL PRIMARY KEY,
                uuid VARCHAR(255) UNIQUE NOT NULL,
                plan_type VARCHAR(50) NOT NULL,
                expiry_time TIMESTAMPTZ NOT NULL,
                subscription_link TEXT,
                created_at TIMESTAMPTZ DEFAULT NOW()
            );
        `);

        // --- MIGRATIONS ---
        // Add all columns idempotently. This makes the function safe to run multiple times.
        await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS cached_subscription TEXT;`);
        await client.query(`ALTER TABLE nodes ADD COLUMN IF NOT EXISTS sub_path TEXT;`);
        await client.query(`ALTER TABLE nodes ADD COLUMN IF NOT EXISTS sub_host TEXT;`);
        await client.query(`ALTER TABLE nodes ADD COLUMN IF NOT EXISTS sub_sni TEXT;`);
        await client.query(`ALTER TABLE nodes ADD COLUMN IF NOT EXISTS sub_port INT;`);
        await client.query(`ALTER TABLE nodes ADD COLUMN IF NOT EXISTS sub_network TEXT;`);
        await client.query(`ALTER TABLE nodes ADD COLUMN IF NOT EXISTS sub_security TEXT;`);
        await client.query(`ALTER TABLE nodes ADD COLUMN IF NOT EXISTS sub_address TEXT;`);
        
        // Clean up the old, now-unused column.
        await client.query(`ALTER TABLE nodes DROP COLUMN IF EXISTS sub_tls;`);
        
        await client.query('COMMIT');
        console.log('Tables created or already exist, and schema migrated successfully.');
    } catch (err) {
        await client.query('ROLLBACK');
        console.error('Error during table creation/migration:', err);
        throw err;
    } finally {
        client.release();
    }
};

module.exports = {
    query: (text, params) => getPool().query(text, params),
    getClient: () => getPool().connect(),
    createTables,
};