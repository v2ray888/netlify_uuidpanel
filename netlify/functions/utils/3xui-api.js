const axios = require('axios');
const { URLSearchParams } = require('url');

// 缓存登录 cookies，避免对同一节点重复登录
// key: node.url, value: { cookie: ['...'], expires: timestamp }
const cookieCache = {};
const COOKIE_LIFETIME_MS = 5 * 60 * 60 * 1000; // 缓存 5 小时

/**
 * 在指定的 3xui 节点上创建一个新的客户端账户。
 * @param {object} node - 节点信息对象，包含 url, username, password, inboundId。
 * @param {object} client - 要创建的客户端信息对象。
 * @returns {Promise<boolean>} - 返回一个布尔值，表示是否创建成功。
 */
async function createClientOnNode(node, client) {
    const logPrefix = `[3XUI-API-CREATE]`;
    console.log(`${logPrefix} Attempting to create client ${client.id} on node: ${node.name}`);
    try {
        // 1. Login using the robust retry mechanism
        const loginCookie = await _loginAndGetCookie(node);
        if (!loginCookie) {
            throw new Error(`Login failed for node ${node.name}`);
        }
        console.log(`${logPrefix} Login successful for ${node.name}.`);

        // 2. Prepare form data for adding the client
        const params = new URLSearchParams();
        params.append('id', node.inboundId);
        params.append('settings', JSON.stringify({ clients: [client] }));
        
        const url = `${node.url}/panel/api/inbounds/addClient`;
        console.log(`${logPrefix} Adding client to inbound ${node.inboundId}.`);

        // 3. Send the creation request
        const addClientResponse = await axios.post(url, params, {
            headers: {
                'Cookie': loginCookie.join(';'),
                'Content-Type': 'application/x-www-form-urlencoded'
            },
            timeout: 20000 // Increased timeout for the request itself
        });

        if (addClientResponse.data.success) {
            console.log(`${logPrefix} Successfully sent creation request for client ${client.id} to node ${node.name}.`);
            return true;
        } else {
            throw new Error(`API reported failure for adding client. Message: ${addClientResponse.data.msg}`);
        }
    } catch (error) {
        console.error(`${logPrefix} CRITICAL ERROR creating client on ${node.name}:`, error.message);
        if (error.response) {
            console.error(`${logPrefix} Error Response Data:`, error.response.data);
        }
        return false;
    }
}

/**
 * 从指定的 3xui 节点上获取特定客户端的分享链接。
 * 支持 sub_address 字段包含多个 IP（每行一个），为每个 IP 生成一个链接。
 * @param {object} node - 节点信息对象。
 * @param {string} userUUID - 要查找的客户端的 UUID。
 * @returns {Promise<string[]|null>} - 返回分享链接字符串数组，如果找不到则返回 null。
 */
async function getClientLinkFromNode(node, userUUID) {
    const logPrefix = `[FAST-LINK-GEN]`;
    console.log(`${logPrefix} Starting link generation for user ${userUUID} on node: ${node.name}`);
    console.log(`${logPrefix} Using override params:`, { path: node.sub_path, host: node.sub_host, sni: node.sub_sni, port: node.sub_port, network: node.sub_network, security: node.sub_security, address: node.sub_address });
    try {
        const loginCookie = await _loginAndGetCookie(node);
        if (!loginCookie) throw new Error("Login failed");

        const listUrl = `${node.url}/panel/api/inbounds/list`;
        const inboundListResponse = await axios.get(listUrl, { headers: { 'Cookie': loginCookie.join(';') }, timeout: 20000 });
        if (!inboundListResponse.data?.success) throw new Error(`Failed to list inbounds: ${inboundListResponse.data?.msg}`);

        const targetInbound = inboundListResponse.data.obj.find(i => i.id === node.inboundId);
        if (!targetInbound) {
            console.warn(`${logPrefix} InboundId ${node.inboundId} not found on node ${node.name}.`);
            return null;
        }

        const settings = JSON.parse(targetInbound.settings || '{}');
        const clientExists = settings.clients?.find(c => c.id.toLowerCase() === userUUID.toLowerCase());
        
        if (!clientExists) {
            console.error(`${logPrefix} Client UUID ${userUUID} not found on node ${node.name}.`);
            return null;
        }
        
        console.log(`${logPrefix} Found client ${userUUID} in inbound ${targetInbound.id} on node ${node.name}.`);

        let streamSettings;
        try {
            streamSettings = JSON.parse(targetInbound.streamSettings || '{}');
        } catch (e) {
            console.error(`${logPrefix} CRITICAL: Failed to parse streamSettings JSON. Raw: ${targetInbound.streamSettings}. Error: ${e.message}`);
            return null;
        }

        const protocol = targetInbound.protocol;
        const panelUrl = new URL(node.url);
        const port = node.sub_port || targetInbound.port;

        // --- Multi-IP Address Logic ---
        const overrideAddresses = (node.sub_address || '')
            .split(',')
            .map(ip => ip.trim())
            .filter(ip => ip);

        const addresses = overrideAddresses.length > 0 ? overrideAddresses : [panelUrl.hostname];
        console.log(`${logPrefix} Generating links for ${addresses.length} addresses.`);

        const generatedLinks = [];

        for (let i = 0; i < addresses.length; i++) {
            const address = addresses[i];
            const remark = addresses.length > 1 
                ? encodeURIComponent(`${node.name}${String(i + 1).padStart(2, '0')}`)
                : encodeURIComponent(node.name);

            const effectiveSecurity = (node.sub_security === 'tls' || node.sub_security === 'reality' || node.sub_security === 'none') ? node.sub_security : (streamSettings?.security ?? 'none');
            
            let link = '';

            if (protocol === 'vless') {
                const query = new URLSearchParams();
                const network = node.sub_network || streamSettings?.network || 'tcp';
                query.append('type', network);
                query.append('security', effectiveSecurity);

                if (network === 'ws') {
                    query.append('path', node.sub_path || streamSettings?.wsSettings?.path || '/');
                    const host = node.sub_host || streamSettings?.wsSettings?.headers?.Host;
                    if (host) query.append('host', host);
                }
                
                if (effectiveSecurity === 'tls' || effectiveSecurity === 'reality') {
                    const securitySettings = effectiveSecurity === 'tls' ? streamSettings?.tlsSettings : streamSettings?.realitySettings;
                    query.append('sni', node.sub_sni || securitySettings?.serverName || address);
                    if (effectiveSecurity === 'reality') {
                        query.append('fp', securitySettings?.fingerprint || 'chrome');
                        query.append('pbk', securitySettings?.publicKey);
                        query.append('sid', securitySettings?.shortId);
                    }
                    const alpn = securitySettings?.alpn;
                    if (alpn) query.append('alpn', alpn);
                }
                
                link = `vless://${userUUID}@${address}:${port}?${query.toString()}#${remark}`;

            } else if (protocol === 'vmess') {
                const vmessConfig = {
                    v: "2",
                    ps: decodeURIComponent(remark), // ps field should not be url-encoded
                    add: address,
                    port: port,
                    id: userUUID,
                    aid: 0,
                    net: node.sub_network || streamSettings?.network || 'tcp',
                    type: "none",
                    host: (node.sub_network === 'ws' || streamSettings?.network === 'ws') ? (node.sub_host || streamSettings?.wsSettings?.headers?.Host || '') : '',
                    path: (node.sub_network === 'ws' || streamSettings?.network === 'ws') ? (node.sub_path || streamSettings?.wsSettings?.path || '/') : '',
                    tls: (effectiveSecurity === 'tls') ? 'tls' : '',
                    sni: (effectiveSecurity === 'tls') ? (node.sub_sni || streamSettings?.tlsSettings?.serverName || address) : ''
                };
                link = `vmess://${Buffer.from(JSON.stringify(vmessConfig)).toString('base64')}`;
            } else {
                console.warn(`${logPrefix} Unsupported protocol for link generation: ${protocol} on address ${address}`);
                continue; // Skip to next address
            }

            console.log(`${logPrefix} Successfully generated link for ${protocol} on address ${address}.`);
            generatedLinks.push(link);
        }

        return generatedLinks.length > 0 ? generatedLinks : null;

    } catch (error) {
        console.error(`${logPrefix} CRITICAL ERROR: ${error.message}`);
        return null;
    }
}

/**
 * 检查指定 3xui 节点的健康状态。
 * @param {object} node - 节点信息对象。
 * @returns {Promise<'online'|'offline'>} - 返回节点状态。
 */
async function checkNodeStatus(node) {
    console.log(`[HEALTH-CHECK] Checking status for node: ${node.name}`);
    try {
        // 使用共享的、带缓存的登录函数来检查连通性
        const cookie = await _loginAndGetCookie(node);
        if (cookie) {
            console.log(`[HEALTH-CHECK] Node ${node.name} is online.`);
            return 'online';
        } else {
            // _loginAndGetCookie 内部会打印详细错误，这里只记录结果
            console.warn(`[HEALTH-CHECK] Node ${node.name} failed to login, marked as offline.`);
            return 'offline';
        }
    } catch (error) {
        // 理论上 _loginAndGetCookie 会处理所有异常并返回 null，但为了保险起见
        console.error(`[HEALTH-CHECK] Node ${node.name} is offline due to an unexpected exception. Error: ${error.message}`);
        return 'offline';
    }
}

/**
 * 获取指定用户的流量信息。
 * @param {object} node - 节点信息对象。
 * @param {string} userUuid - 用户的 UUID。
 * @returns {Promise<object|null>} - 返回用户的流量对象 { up, down, total } 或 null。
 */
async function getUserTraffic(node, userUuid) {
    console.log(`[TRAFFIC-QUERY] Getting traffic for user ${userUuid} on node ${node.name}`);
    try {
        const loginCookie = await _loginAndGetCookie(node);
        if (!loginCookie) return null;

        const response = await axios.get(`${node.url}/panel/api/inbounds/list`, {
            headers: { 'Cookie': loginCookie.join(';') },
            timeout: 20000
        });

        const inbound = response.data.obj.find(i => i.id === node.inboundId);
        if (!inbound || !inbound.settings) {
            console.warn(`[TRAFFIC-QUERY] Inbound ID ${node.inboundId} not found on node ${node.name}.`);
            return null;
        }

        const clients = JSON.parse(inbound.settings).clients;
        const client = clients.find(c => c.id === userUuid);

        if (client) {
            console.log(`[TRAFFIC-QUERY] Found client on node ${node.name}. Traffic: up=${client.up}, down=${client.down}, total=${client.totalGB}`);
            return {
                up: client.up || 0,
                down: client.down || 0,
                total: client.totalGB || 0
            };
        } else {
            console.warn(`[TRAFFIC-QUERY] User UUID ${userUuid} not found in inbound ${node.inboundId} on node ${node.name}.`);
            return null;
        }
    } catch (error) {
        console.error(`[TRAFFIC-QUERY] Error getting traffic from node ${node.name}:`, error.message);
        return null;
    }
}

// 内部函数，用于登录并获取 cookie，带有缓存和重试机制
async function _loginAndGetCookie(node) {
    const cacheKey = node.url;
    const now = Date.now();

    // 1. 检查缓存中是否有有效 cookie
    if (cookieCache[cacheKey] && cookieCache[cacheKey].expires > now) {
        console.log(`[3XUI-API-INTERNAL] Using cached cookie for ${node.name}.`);
        return cookieCache[cacheKey].cookie;
    }

    // 2. 如果缓存无效或不存在，则执行登录
    console.log(`[3XUI-API-INTERNAL] No valid cached cookie for ${node.name}. Attempting new login.`);
    const retries = 2;
    const delay = 1500;
    for (let i = 0; i <= retries; i++) {
        try {
            const response = await axios.post(`${node.url}/login`, {
                username: node.username,
                password: node.password,
            }, { timeout: 20000 });

            const cookie = response.headers['set-cookie'];
            if (response.status === 200 && cookie) {
                console.log(`[3XUI-API-INTERNAL] Login successful for ${node.name}. Caching cookie for 5 hours.`);
                // 3. 登录成功，存入缓存
                cookieCache[cacheKey] = {
                    cookie: cookie,
                    expires: now + COOKIE_LIFETIME_MS
                };
                return cookie;
            }
            throw new Error(`Login response was not successful (status: ${response.status}) or cookie was missing.`);
        } catch (error) {
            if (i === retries) {
                console.error(`[3XUI-API-INTERNAL] Login failed permanently for node ${node.name} after ${retries + 1} attempts:`, error.message);
                // 永久失败时，清除可能存在的旧缓存
                delete cookieCache[cacheKey];
                return null; // 在所有重试失败后返回 null
            }
            console.warn(`[3XUI-API-INTERNAL] Login attempt ${i + 1} for ${node.name} failed. Retrying in ${delay}ms... Error: ${error.message}`);
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
    return null; // 理论上不会执行到这里，但作为保障
}


/**
 * 更新指定节点上的用户（主要用于续费更新到期时间）。
 * @param {object} node - 节点信息对象。
 * @param {string} userUuid - 用户的 UUID。
 * @param {number} newExpiryTime - 新的到期时间戳 (毫秒)。
 * @returns {Promise<boolean>} - 返回是否更新成功。
 */
async function updateUserOnNode(node, userUuid, newExpiryTime) {
    const logPrefix = `[3XUI-API-RENEW]`;
    console.log(`${logPrefix} Starting renewal for user ${userUuid} on node ${node.name}.`);
    
    try {
        const loginCookie = await _loginAndGetCookie(node);
        if (!loginCookie) {
            throw new Error("Login failed, could not get cookie.");
        }

        // 1. Get the full list of inbounds to find the one we need to modify
        const listUrl = `${node.url}/panel/api/inbounds/list`;
        const listResponse = await axios.get(listUrl, {
            headers: { 'Cookie': loginCookie.join(';') },
            timeout: 20000
        });

        if (!listResponse.data || !listResponse.data.success) {
            throw new Error(`Failed to list inbounds. Response: ${JSON.stringify(listResponse.data)}`);
        }

        const inboundToUpdate = listResponse.data.obj.find(i => i.id === node.inboundId);
        if (!inboundToUpdate) {
            console.warn(`${logPrefix} Inbound ID ${node.inboundId} not found on node ${node.name}.`);
            return false;
        }

        // 2. Find and update the client in the settings
        const settings = JSON.parse(inboundToUpdate.settings);
        const clientIndex = settings.clients.findIndex(c => c.id === userUuid);

        if (clientIndex === -1) {
            console.warn(`${logPrefix} User ${userUuid} not found in inbound ${node.inboundId}, cannot update.`);
            return true; // Not an error, just doesn't exist here.
        }

        // Update client expiry time
        console.log(`${logPrefix} Updating expiryTime for ${userUuid} to ${new Date(newExpiryTime).toISOString()}`);
        settings.clients[clientIndex].expiryTime = newExpiryTime;
        // NOTE: This version does not update traffic limit. This needs to be addressed later.
        
        // 3. Prepare the full inbound object for the update payload
        const updatePayload = { ...inboundToUpdate };
        updatePayload.settings = JSON.stringify(settings);

        // 4. Post to the correct API endpoint with a JSON payload
        const updateUrl = `${node.url}/panel/api/inbounds/update/${inboundToUpdate.id}`;
        console.log(`${logPrefix} Posting update for inbound ${inboundToUpdate.id} to ${updateUrl}`);
        
        const updateResponse = await axios.post(updateUrl, updatePayload, {
            headers: {
                'Cookie': loginCookie.join(';'),
                'Content-Type': 'application/json'
            },
            timeout: 20000
        });

        if (updateResponse.data.success) {
            console.log(`${logPrefix} Successfully updated user ${userUuid} on node ${node.name}.`);
            return true;
        } else {
            console.error(`${logPrefix} API call to update inbound failed. Message: ${updateResponse.data.msg}`);
            return false;
        }

    } catch (error) {
        console.error(`${logPrefix} CRITICAL ERROR updating user on node ${node.name}:`, error.message);
        if (error.response) {
            console.error(`${logPrefix} Error Response Data:`, JSON.stringify(error.response.data, null, 2));
            console.error(`${logPrefix} Error Response Status:`, error.response.status);
        }
        return false;
    }
}

module.exports = { createClientOnNode, getClientLinkFromNode, checkNodeStatus, getUserTraffic, updateUserOnNode };