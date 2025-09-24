const { query } = require('./utils/db');
const jwt = require('jsonwebtoken');

// Helper to convert array of objects to a CSV string
const toCsv = (data) => {
    if (!data || data.length === 0) {
        return 'no_data_found';
    }
    const headers = Object.keys(data[0]);
    const csvRows = [];
    csvRows.push(headers.join(','));

    for (const row of data) {
        const values = headers.map(header => {
            const val = row[header] === null || row[header] === undefined ? '' : row[header];
            const escaped = ('' + val).replace(/"/g, '""');
            return `"${escaped}"`;
        });
        csvRows.push(values.join(','));
    }
    return csvRows.join('\n');
};

exports.handler = async (event, context) => {
    const logPrefix = `[EXPORT]`;

    // 1. Authentication
    const authHeader = event.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return { statusCode: 401, body: 'Unauthorized: Missing token' };
    }
    const token = authHeader.split(' ')[1];
    try {
        jwt.verify(token, process.env.JWT_SECRET);
    } catch (error) {
        return { statusCode: 401, body: 'Unauthorized: Invalid token' };
    }
    console.log(`${logPrefix} Authenticated successfully.`);

    // 2. Get query parameters
    const { packageType, status } = event.queryStringParameters || {};
    console.log(`${logPrefix} Export requested with filters: packageType=${packageType}, status=${status}`);

    try {
        // 3. Build SQL query based on codes table
        let sql = `
            SELECT 
                rc.code,
                rc.plan_type,
                rc.created_at AS code_created_at,
                rc.status,
                rc.used_by,
                rc.expiry_time
            FROM 
                codes rc
        `;
        
        const conditions = [];
        const params = [];
        let paramIndex = 1;

        if (packageType && ['monthly', 'quarterly', 'yearly', 'all'].includes(packageType) && packageType !== 'all') {
            conditions.push(`rc.plan_type = $${paramIndex++}`);
            params.push(packageType);
        }

        if (status && ['used', 'unused', 'all'].includes(status) && status !== 'all') {
            conditions.push(`rc.status = $${paramIndex++}`);
            params.push(status);
        }
        
        if (conditions.length > 0) {
            sql += ' WHERE ' + conditions.join(' AND ');
        }
        
        sql += ' ORDER BY rc.created_at DESC';

        // 4. Execute query
        console.log(`${logPrefix} Executing SQL: ${sql} with params: ${JSON.stringify(params)}`);
        const { rows } = await query(sql, params);
        console.log(`${logPrefix} Found ${rows.length} records to export.`);

        // 5. Convert to CSV
        const csvData = toCsv(rows);
        const fileName = `export_${packageType || 'all'}_${status || 'all'}_${new Date().toISOString().split('T')[0]}.csv`;

        // 6. Return response to trigger download
        return {
            statusCode: 200,
            headers: {
                'Content-Type': 'text/csv; charset=utf-8',
                'Content-Disposition': `attachment; filename="${fileName}"`
            },
            body: csvData
        };

    } catch (error) {
        console.error(`${logPrefix} CRITICAL ERROR:`, error);
        return {
            statusCode: 500,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ success: false, error: 'Internal Server Error', message: error.message })
        };
    }
};