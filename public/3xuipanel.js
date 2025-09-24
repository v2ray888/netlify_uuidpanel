document.addEventListener('DOMContentLoaded', () => {
    const pages = document.querySelectorAll('.page');
    const navLinks = document.querySelectorAll('.sidebar-nav .nav-item');
    const logoutButton = document.getElementById('logout-button');

    // --- API Helper ---
    const callApi = async (func, { action, payload } = {}) => {
        const token = localStorage.getItem('jwt');
        if (!token) {
            window.location.href = '/3xuipanel-login.html';
            throw new Error('Not authenticated');
        }

        const response = await fetch(`/.netlify/functions/${func}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ action, payload })
        });

        if (response.status === 401) {
            localStorage.removeItem('jwt');
            window.location.href = '/3xuipanel-login.html';
            throw new Error('Unauthorized');
        }

        const data = await response.json();
        if (!response.ok || !data.success) {
            throw new Error(data.message || `API Error: ${response.statusText}`);
        }
        return data;
    };

    // --- Navigation ---
    function showPage(targetId) {
        pages.forEach(page => page.classList.toggle('active', page.id === targetId));
        navLinks.forEach(link => link.classList.toggle('active', link.getAttribute('href') === `#${targetId}`));
    }

    navLinks.forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            const targetId = link.getAttribute('href').substring(1);
            showPage(targetId);
            if (targetId === 'dashboard') loadDashboardData();
            if (targetId === 'nodes') loadNodes();
            if (targetId === 'codes') loadCodes(1);
        });
    });

    // --- Authentication ---
    if (!localStorage.getItem('jwt')) {
        window.location.href = '/3xuipanel-login.html';
        return; // Stop script execution
    }

    logoutButton.addEventListener('click', () => {
        localStorage.removeItem('jwt');
        window.location.href = '/3xuipanel-login.html';
    });

    // --- Dashboard Page ---
    async function loadDashboardData() {
        try {
            const token = localStorage.getItem('jwt');
            const response = await fetch('/.netlify/functions/stats', {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (response.status === 401) throw new Error('Unauthorized');
            const data = await response.json();
            if (!data.success) throw new Error(data.message);

            const statsData = data.stats;
            document.getElementById('nodes-online').textContent = statsData.nodes.online;
            document.getElementById('nodes-total').textContent = statsData.nodes.total;
            document.getElementById('total-users').textContent = statsData.users.total;

            const usedCodes = statsData.codes.used_by_plan;
            const usedTotal = (usedCodes.monthly || 0) + (usedCodes.quarterly || 0) + (usedCodes.yearly || 0);
            document.getElementById('codes-used-total').textContent = usedTotal;
            document.getElementById('codes-monthly').textContent = usedCodes.monthly || 0;
            document.getElementById('codes-quarterly').textContent = usedCodes.quarterly || 0;
            document.getElementById('codes-yearly').textContent = usedCodes.yearly || 0;
        } catch (error) {
            console.error('Failed to load dashboard stats:', error);
            if (error.message === 'Unauthorized') {
                localStorage.removeItem('jwt');
                window.location.href = '/3xuipanel-login.html';
            } else {
                alert('加载统计数据失败: ' + error.message);
            }
        }
    }

    // --- Node Management Page ---
    const nodeForm = document.getElementById('node-form');
    const nodeList = document.getElementById('node-list');
    const nodeEditName = document.getElementById('node-edit-name');
    const nodeSubmitButton = document.getElementById('node-submit-button');

    async function loadNodes() {
        try {
            const data = await callApi('admin', { action: 'getNodes' });
            nodeList.innerHTML = ''; // Clear existing list
            data.nodes.forEach(node => {
                const row = document.createElement('tr');
                row.innerHTML = `
                    <td>${node.name}</td>
                    <td>${node.url}</td>
                    <td><span class="status ${node.status === 'online' ? 'status-online' : 'status-offline'}">${node.status}</span></td>
                    <td>
                        <button class="action-btn edit-btn" data-name="${node.name}"><i class="fas fa-edit"></i></button>
                        <button class="action-btn delete-btn" data-name="${node.name}"><i class="fas fa-trash"></i></button>
                    </td>
                `;
                nodeList.appendChild(row);
            });
        } catch (error) {
            console.error('Failed to load nodes:', error);
            alert('加载节点列表失败: ' + error.message);
        }
    }
    
    nodeList.addEventListener('click', async (e) => {
        const target = e.target.closest('button');
        if (!target) return;

        const nodeName = target.dataset.name;

        if (target.classList.contains('delete-btn')) {
            if (confirm(`确定要删除节点 \\"${nodeName}\\" 吗？`)) {
                try {
                    await callApi('admin', { action: 'deleteNode', payload: { name: nodeName } });
                    loadNodes(); // Refresh list
                } catch (error) {
                    console.error('Failed to delete node:', error);
                    alert('删除失败！ ' + error.message);
                }
            }
        } else if (target.classList.contains('edit-btn')) {
            try {
                const data = await callApi('admin', { action: 'getNodes' });
                const nodeToEdit = data.nodes.find(n => n.name === nodeName);
                if (nodeToEdit) {
                    nodeEditName.value = nodeToEdit.name;
                    document.getElementById('node-name').value = nodeToEdit.name;
                    document.getElementById('node-url').value = nodeToEdit.url;
                    document.getElementById('node-username').value = nodeToEdit.username;
                    document.getElementById('node-password').value = ''; // Do not display password
                    document.getElementById('node-inbound-id').value = nodeToEdit.inboundId;
                    document.getElementById('node-sub-path').value = nodeToEdit.sub_path || '';
                    document.getElementById('node-sub-host').value = nodeToEdit.sub_host || '';
                    document.getElementById('node-sub-sni').value = nodeToEdit.sub_sni || '';
                    document.getElementById('node-sub-port').value = nodeToEdit.sub_port || '';
                    document.getElementById('node-sub-network').value = nodeToEdit.sub_network || '';
                    document.getElementById('node-sub-address').value = nodeToEdit.sub_address || '';
                    document.getElementById('node-sub-security').value = nodeToEdit.sub_security || '';
                    nodeSubmitButton.textContent = '更新节点';
                    document.getElementById('node-name').readOnly = true;
                    window.scrollTo(0, 0);
                }
            } catch(error) {
                console.error('Failed to get node for editing:', error);
                alert('获取节点信息失败: ' + error.message);
            }
        }
    });

    nodeForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const isEditing = !!nodeEditName.value;
        const formData = {
            name: document.getElementById('node-name').value,
            url: document.getElementById('node-url').value,
            username: document.getElementById('node-username').value,
            password: document.getElementById('node-password').value,
            inboundId: parseInt(document.getElementById('node-inbound-id').value, 10),
            sub_path: document.getElementById('node-sub-path').value || null,
            sub_host: document.getElementById('node-sub-host').value || null,
            sub_sni: document.getElementById('node-sub-sni').value || null,
            sub_port: document.getElementById('node-sub-port').value ? parseInt(document.getElementById('node-sub-port').value, 10) : null,
            sub_network: document.getElementById('node-sub-network').value || null,
            sub_address: document.getElementById('node-sub-address').value || null,
            sub_security: document.getElementById('node-sub-security').value || null,
        };
        
        if (isEditing && !formData.password) {
            delete formData.password;
        }

        try {
            await callApi('admin', { action: 'addNode', payload: formData });
            alert(`节点已成功${isEditing ? '更新' : '添加'}！`);
            clearNodeForm();
            loadNodes();
        } catch (error) {
            console.error('Failed to save node:', error);
            alert('操作失败！ ' + error.message);
        }
    });
    
    function clearNodeForm() {
        nodeForm.reset();
        nodeEditName.value = '';
        nodeSubmitButton.textContent = '添加新节点';
        document.getElementById('node-name').readOnly = false;
    }

    document.getElementById('node-clear-button').addEventListener('click', clearNodeForm);

    // --- Code Management Page ---
    const codeGenerationForm = document.getElementById('code-generation-form');
    const codeListBody = document.getElementById('code-list');
    const searchCodeInput = document.getElementById('search-code');
    const filterStatusSelect = document.getElementById('filter-status');

    // Pagination elements
    const prevPageBtn = document.getElementById('prev-page');
    const nextPageBtn = document.getElementById('next-page');
    const pageInfoSpan = document.getElementById('page-info');
    let currentPage = 1;
    let totalPages = 1;

    // Function to render codes
    function renderCodes(codes) {
        codeListBody.innerHTML = '';
        if (!codes || codes.length === 0) {
            codeListBody.innerHTML = '<tr><td colspan="6">没有找到兑换码。</td></tr>';
            return;
        }
        codes.forEach(code => {
            const row = document.createElement('tr');
            const planMap = { monthly: '包月', quarterly: '包季', yearly: '包年' };
            const statusMap = { unused: '未使用', used: '已使用' };
            const statusClass = code.status === 'used' ? 'status-offline' : 'status-online';

            row.innerHTML = `
                <td><code>${code.code}</code></td>
                <td>${planMap[code.plan_type] || code.plan_type}</td>
                <td><span class="status ${statusClass}">${statusMap[code.status] || code.status}</span></td>
                <td>${code.used_by || '--'}</td>
                <td>${code.expiry_time || '--'}</td>
                <td>
                    <button class="action-btn delete-code-btn" data-code="${code.code}" title="删除"><i class="fas fa-trash"></i></button>
                </td>
            `;
            codeListBody.appendChild(row);
        });
    }

    // Function to update pagination controls
    function updatePagination() {
        pageInfoSpan.textContent = `第 ${currentPage} / ${totalPages} 页`;
        prevPageBtn.disabled = currentPage <= 1;
        nextPageBtn.disabled = currentPage >= totalPages;
    }

    // Function to load codes from the backend
    async function loadCodes(page = 1) {
        currentPage = page;
        const searchTerm = searchCodeInput.value;
        const filterStatus = filterStatusSelect.value;
        try {
            codeListBody.innerHTML = '<tr><td colspan="6">加载中...</td></tr>';
            const data = await callApi('admin', {
                action: 'getCodes',
                payload: { searchTerm, filterStatus, page: currentPage, limit: 10 }
            });
            renderCodes(data.codes);
            totalPages = data.totalPages || 1;
            updatePagination();
        } catch (error) {
            console.error('Failed to load codes:', error);
            codeListBody.innerHTML = `<tr><td colspan="6">加载失败: ${error.message}</td></tr>`;
        }
    }

    // Event listener for code generation
    document.getElementById('generate-codes-button').addEventListener('click', async () => {
        const planType = document.getElementById('plan-type-select').value;
        const quantity = parseInt(document.getElementById('code-quantity').value, 10);
        const button = document.getElementById('generate-codes-button');

        if (!quantity || quantity < 1 || quantity > 100) {
            alert('请输入1-100之间的有效数量。');
            return;
        }

        button.disabled = true;
        button.textContent = '生成中...';

        try {
            await callApi('admin', {
                action: 'generateCodes',
                payload: { planType, quantity }
            });
            alert(`${quantity}个兑换码已成功生成！`);
            loadCodes(1); // Refresh the list to the first page
        } catch (error) {
            console.error('Failed to generate codes:', error);
            alert('生成失败: ' + error.message);
        } finally {
            button.disabled = false;
            button.textContent = '生成';
        }
    });

    // Event listeners for filtering and searching
    let searchTimeout;
    searchCodeInput.addEventListener('input', () => {
        clearTimeout(searchTimeout);
        searchTimeout = setTimeout(() => loadCodes(1), 300); // Debounce and reset to page 1
    });
    filterStatusSelect.addEventListener('change', () => loadCodes(1)); // Reset to page 1

    // Event listeners for pagination buttons
    prevPageBtn.addEventListener('click', () => {
        if (currentPage > 1) {
            loadCodes(currentPage - 1);
        }
    });
    nextPageBtn.addEventListener('click', () => {
        if (currentPage < totalPages) {
            loadCodes(currentPage + 1);
        }
    });

    // Event listener for deleting codes
    codeListBody.addEventListener('click', async (e) => {
        const target = e.target.closest('button.delete-code-btn');
        if (!target) return;

        const code = target.dataset.code;
        if (confirm(`确定要删除兑换码 \\"${code}\\" 吗？此操作不可撤销。`)) {
            try {
                await callApi('admin', { action: 'deleteCode', payload: { code } });
                // If the last item on a page is deleted, go to the previous page
                if (codeListBody.children.length === 1 && currentPage > 1) {
                    loadCodes(currentPage - 1);
                } else {
                    loadCodes(currentPage);
                }
            } catch (error) {
                console.error('Failed to delete code:', error);
                alert('删除失败: ' + error.message);
            }
        }
    });

    // --- Initial Load ---
    const initialPage = window.location.hash.substring(1) || 'dashboard';
    showPage(initialPage);
    if (initialPage === 'dashboard') loadDashboardData();
    if (initialPage === 'nodes') loadNodes();
    if (initialPage === 'codes') loadCodes(1);

    // --- Data Export ---
    const exportBtn = document.getElementById('export-data-btn');
    if (exportBtn) {
        exportBtn.addEventListener('click', async () => {
            const exportPackageTypeSelect = document.getElementById('export-package-type');
            const exportStatusSelect = document.getElementById('export-status');
            const packageType = exportPackageTypeSelect.value;
            const status = exportStatusSelect.value;
            const token = localStorage.getItem('jwt');

            if (!token) {
                alert('认证失败，请重新登录。');
                window.location.href = '/3xuipanel-login.html';
                return;
            }
            
            const buttonOriginalText = exportBtn.innerHTML;
            exportBtn.disabled = true;
            exportBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 导出中...';

            try {
                const url = `/.netlify/functions/export-users?packageType=${packageType}&status=${status}`;

                const response = await fetch(url, {
                    method: 'GET',
                    headers: {
                        'Authorization': `Bearer ${token}`
                    }
                });

                if (!response.ok) {
                    const errorData = await response.json().catch(() => ({ message: '服务器返回了非JSON格式的错误。' }));
                    throw new Error(errorData.message || `导出失败，状态码: ${response.status}`);
                }

                const blob = await response.blob();
                const downloadUrl = window.URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.style.display = 'none';
                a.href = downloadUrl;
                const date = new Date().toISOString().split('T')[0];
                a.download = `export-${date}-${packageType}-${status}.csv`;
                document.body.appendChild(a);
                a.click();
                window.URL.revokeObjectURL(downloadUrl);
                a.remove();

            } catch (error) {
                console.error('Export failed:', error);
                alert('导出数据失败: ' + error.message);
            } finally {
                exportBtn.disabled = false;
                exportBtn.innerHTML = buttonOriginalText;
            }
        });
    }
});