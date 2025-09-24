# 3xui 节点聚合管理系统 V1.0

## 1. 项目概述

本项目是一个轻量级的 Web 应用，旨在集中管理多个 3xui 面板的账号和订阅服务。系统采用 Serverless 架构，实现了面向最终用户的兑换入口和面向管理员的后台管理界面，具备高可用性和易于部署的特性。

---

## 2. V1.0 已实现功能

### 用户前端 (`/public`)

-   **兑换页面 (`index.html`)**: 简洁的兑换码输入与提交界面。
-   **用户中心 (`user.html`)**: 兑换成功后，可展示中文套餐类型、精确到日期的到期时间、聚合订阅链接，并能生成可供手机扫描的二维码。

### 管理员后台 (`/public/admin.html`, `/public/admin-dashboard.html`)

-   **安全登录**: 基于 Netlify 环境变量中配置的密码和 JWT (JSON Web Token) 实现安全认证。
-   **节点管理**: 支持添加、查看、删除多个 3xui 面板节点信息（面板地址、API 凭据、入站 ID）。
-   **兑换码管理**: 支持按套餐（包月/包季/包年）批量生成兑换码，并能在列表中查看其状态、使用者和到期时间。

### 后端服务 (`/netlify/functions`)

-   **数据库**: 采用 **Neon** 提供的免费 **PostgreSQL** 数据库，实现了稳定、持久的数据存储。
-   **核心业务逻辑**:
    -   `admin.js`: 处理所有管理员操作，包括登录、节点管理和兑换码生成，并包含一个用于初始化数据库表的 `setup` 动作。
    -   `redeem.js`: 处理用户兑换流程，通过数据库事务确保数据一致性，并能精准调用 3xui 面板 API 创建用户。
    -   `subscription.js`: 根据用户 UUID 动态生成聚合所有可用节点的 Base64 订阅链接。

---

## 3. 技术栈

-   **前端**: 原生 HTML, CSS, JavaScript
-   **后端**: Netlify Functions (Node.js)
-   **数据库**: Neon (PostgreSQL)
-   **部署**: Netlify CLI / Git

---

## 4. 部署指南

**步骤 1: 安装依赖与登录**
```bash
# 安装 Netlify CLI (如果尚未安装)
npm install netlify-cli -g

# 登录 Netlify 账户
netlify login

# 安装项目所需的 Node.js 库
npm install
```

**步骤 2: 链接项目并设置环境变量**
```bash
# 将项目文件夹链接到 Netlify 上的一个站点
netlify link

# 设置管理员后台密码
netlify env:set ADMIN_PASSWORD your_strong_password_here

# 设置用于 Token 加密的密钥 (请使用一个复杂的随机字符串)
netlify env:set JWT_SECRET your_super_secret_jwt_key_here

# 设置你的 Neon PostgreSQL 数据库连接字符串
netlify env:set DATABASE_URL "postgresql://user:password@host/dbname?sslmode=require"
```

**步骤 3: 部署到生产环境**
```bash
netlify deploy --prod
```

**步骤 4: 初始化数据库 (仅需执行一次)**
部署成功后，登录到您的管理员后台。按 `F12` 打开浏览器开发者工具，在“控制台 (Console)”中粘贴并执行以下代码，以创建数据库表：
```javascript
fetch('/.netlify/functions/admin', {
    method: 'POST',
    headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${sessionStorage.getItem('admin-token')}`
    },
    body: JSON.stringify({ action: 'setup' })
})
.then(res => res.json())
.then(data => console.log('数据库初始化结果:', data))
.catch(err => console.error('初始化失败:', err));
```
看到成功消息后，您的系统便可正式使用。

---

## 5. V2.0 功能规划建议

### 健壮性与容灾
-   **节点状态自动巡检**: 开发定时任务，定期检查节点 API 连通性，并在后台展示。
-   **智能订阅生成**: 生成订阅链接时，自动排除“离线”的节点。

### 用户体验与自助服务
-   **流量查询**: 在用户中心增加自助查询已用/剩余流量的功能。
-   **续费功能**: 允许用户使用新兑换码在原到期时间上延长有效期。
-   **客户端教程**: 增加针对不同客户端（Clash, Shadowrocket 等）的图文教程。

### 管理功能增强
-   **统计仪表盘**: 在后台首页增加图表，展示活跃用户、兑换量等关键指标。
-   **兑换码精细化管理**: 支持单个兑换码的编辑/删除，并为列表增加分页。
-   **支持 Clash 等订阅格式**: 改造 `subscription.js`，使其能返回不同格式的订阅内容。