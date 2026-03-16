# Acumatica MCP Server — Architecture & Development Plan

> **Purpose**: Read-only MCP server exposing Acumatica data to Claude (and other LLMs) for analytics.
> **Status**: Planning phase — ready to begin Phase 1
> **Last updated**: 2026-02-24

---

## Instance Details

| Setting | Value |
|---------|-------|
| Base URL | `https://live.cloudcybercore.com/TuxtonChinaInc` |
| Company (login) | `TuxtonTest` |
| Build | `25.200.0248` |
| API Endpoint Version | `25.200.001` |
| API Endpoint Name | `Default` |

**Concrete API URLs:**
```
POST https://live.cloudcybercore.com/TuxtonChinaInc/entity/auth/login
GET  https://live.cloudcybercore.com/TuxtonChinaInc/entity/Default/25.200.001/SalesOrder
GET  https://live.cloudcybercore.com/TuxtonChinaInc/entity/Default/25.200.001/GI/{InquiryName}
GET  https://live.cloudcybercore.com/TuxtonChinaInc/entity/Default/25.200.001/StockItem
```

---

## Goals

- Expose Acumatica data as MCP tools so Claude can query and analyze it conversationally
- Start with Sales Orders (via GI) and Inventory; design for easy entity expansion
- Read-only access only (no mutations in scope)
- Simple PoC first, production-ready in later phases

---

## Key Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Runtime | TypeScript / Node.js | First-class MCP SDK support, most examples in TS |
| MCP Transport | stdio | Simplest for local Claude Desktop/Code integration |
| Acumatica API | REST Contract-Based API + GI | Entity API for inventory; GI for sales analytics |
| Authentication | Username + Password (cookie session) | Simplest for PoC; OAuth planned for Phase 3 |
| Access Mode | Read-only | Analytics use case; mutations out of scope for now |
| Sales Order Data | Generic Inquiry (GI) | More flexible cross-entity view for analytics |

---

## Architecture Overview

```
Claude (MCP Client)
       │  stdio
       ▼
┌──────────────────────────────────────┐
│           MCP Server                 │
│  (TypeScript / @modelcontextprotocol/sdk) │
│                                      │
│  Tool Registry                       │
│   ├─ sales-orders tools (via GI)     │
│   ├─ inventory tools (via REST API)  │
│   └─ [future entity tools]           │
│                                      │
│  Acumatica Client                    │
│   ├─ Session management (cookie)     │
│   ├─ REST entity GET                 │
│   └─ GI GET                          │
└──────────────┬───────────────────────┘
               │ HTTPS REST
               ▼
  https://live.cloudcybercore.com/TuxtonChinaInc
  /entity/Default/25.200.001/...
```

### MCP Primitives Used

- **Tools** — primary interface; each tool maps to a read query
- **Resources** — (Phase 2) expose entity schemas as reference docs
- **Prompts** — (Phase 2) pre-built analytics prompt templates

---

## Acumatica API Details

### Entity REST API

**Pattern:**
```
GET /entity/Default/25.200.001/{Entity}?$filter=...&$select=...&$top=...
```

**OData query parameters:**
- `$filter` — filter records (e.g., `Status eq 'Open'`)
- `$select` — limit returned fields
- `$expand` — include nested/related objects (e.g., `Details`)
- `$top` / `$skip` — pagination
- `$orderby` — sorting

### Generic Inquiry (GI) API

**Pattern:**
```
GET /entity/Default/25.200.001/GI/{InquiryTitle}?{paramName}={value}&$filter=...
```

GIs support the same OData `$filter`, `$select`, `$top`, `$orderby` params.
GI parameters (defined in Acumatica GI designer) are passed as regular query params.

**Example:**
```
GET /entity/Default/25.200.001/GI/SalesOrderAnalytics?DateFrom=2025-01-01&$top=100
```

### Auth Flow
1. `POST /entity/auth/login` with JSON `{ "name": "...", "password": "...", "company": "TuxtonTest" }`
2. Response sets a `.ASPXAUTH` session cookie — include on all subsequent requests
3. `POST /entity/auth/logout` on server shutdown

---

## Acumatica Setup Required (Before Phase 1)

### 1. Create an API User
- In Acumatica: **System > User Management > Users (SM201010)**
- Create a new user (e.g., `claude-api`)
- Enable **"Web Service Access"** checkbox
- Assign a role with read access to: Sales Orders, Inventory
- Set a strong password

### 2. Create the Sales Order Generic Inquiry
- In Acumatica: **System > Customization > Generic Inquiries (SM208000)**
- Create a new GI (or confirm an existing one) named e.g. `SalesOrderAnalytics`
- Suggested fields to include:
  - Order Type, Order Nbr, Status, Date, Customer ID, Customer Name
  - Order Total, Tax Total, Discount Total
  - Requested On, Cancelled Qty, Open Qty
  - Salesperson
- Suggested filter parameters: Date From/To, Customer ID, Status, Salesperson
- **Important**: Enable **"Web Service"** on the GI (checkbox in GI designer) so it's accessible via REST
- Note the exact GI name — it's used in the API URL

### 3. Verify API Access
Test with curl after setup:
```bash
# Login
curl -X POST https://live.cloudcybercore.com/TuxtonChinaInc/entity/auth/login \
  -H "Content-Type: application/json" \
  -d '{"name":"claude-api","password":"...","company":"TuxtonTest"}' \
  -c cookies.txt

# Test GI
curl https://live.cloudcybercore.com/TuxtonChinaInc/entity/Default/25.200.001/GI/SalesOrderAnalytics?$top=5 \
  -b cookies.txt
```

---

## Project Structure

```
acu-mcp/
├── src/
│   ├── index.ts              # MCP server entry point, tool registration
│   ├── client/
│   │   └── acumatica.ts      # HTTP client: auth, session, GET entity, GET GI
│   ├── tools/
│   │   ├── index.ts          # Aggregates and exports all tools
│   │   ├── sales-orders.ts   # Sales Order tools (GI-based)
│   │   └── inventory.ts      # Inventory tools (REST entity-based)
│   └── types/
│       └── acumatica.ts      # TypeScript types for Acumatica entities
├── .env                      # Local secrets (gitignored)
├── .env.example              # Template (committed)
├── .gitignore
├── package.json
└── tsconfig.json
```

### Adding a New Entity (Pattern)
1. Create `src/tools/{entity}.ts` — define tools for the entity
2. Register tools in `src/tools/index.ts`
3. Add TypeScript types to `src/types/acumatica.ts`
4. No changes to core server or client needed

---

## Tools — Phase 1 (PoC)

### Sales Orders — via Generic Inquiry

| Tool | Description | Key Params |
|------|-------------|------------|
| `query_sales_orders` | Query SO GI with filters — returns list of orders | `dateFrom`, `dateTo`, `customerID`, `status`, `salesperson`, `top` |
| `get_sales_order` | Get a single SO with line details via REST entity API | `orderType`, `orderNbr` |

> `query_sales_orders` uses the GI for flexible analytics queries.
> `get_sales_order` uses the entity API for full line-item detail on a specific order.

### Inventory — via REST Entity API

| Tool | Description | Key Params |
|------|-------------|------------|
| `list_inventory_items` | List stock items with status/class filter | `itemClass`, `itemStatus`, `top` |
| `get_inventory_item` | Get a specific item with warehouse quantities | `inventoryID` |

---

## Development Phases

### Phase 1 — PoC
- [x] Acumatica setup: API user `mcp-user` created with all viewer roles
- [x] Project scaffold: `package.json`, `tsconfig.json`, `.gitignore`, `.env`, `.env.example`
- [x] Acumatica client (`src/client/acumatica.ts`): login, logout, GET entity, GET GI
- [x] Sales Order tools: `query_sales_orders` (entity API), `get_sales_order` (entity + $expand)
- [x] Inventory tools: `list_inventory_items`, `get_inventory_item`
- [x] MCP server wiring (`src/index.ts`) with `McpServer` + stdio transport
- [x] Build clean, MCP tools/list working
- [x] `query_sales_orders` confirmed returning live Acumatica data
- [x] Increase `mcp-user` concurrent API login limit in SM201010
- [x] All 4 tools confirmed with live data
- [x] Wire into Claude Desktop / Claude Code

---

## Entity Access Audit (mcp-user, 2026-03-16)

### OData v3 — Generic Inquiries (8/32 accessible)

| Entity | Access |
|--------|--------|
| BI-InventoryItems | ✅ |
| InvoicedItems | ✅ |
| SO-Shipment | ✅ |
| SO-Invoice | ✅ |
| AR-Customer Locations | ✅ |
| CR-CampaignSalesOrders | ✅ |
| DB-CashByPeriod | ✅ |
| ExportStockitems | ✅ |
| BI-Customers | ❌ 403 |
| BI-ARInvoices | ❌ 403 |
| BI-GLBudgetActual | ❌ 403 |
| BI-Employees | ❌ 403 |
| BI-Opportunities | ❌ 403 |
| BI-Leads | ❌ 403 |
| BI-Cases | ❌ 403 |
| BI-OppStages | ❌ 403 |
| BI-Dates | ❌ 403 |
| BI-BranchCompany | ❌ 403 |
| BI-LeadConversion | ❌ 403 |
| DB-StorageDetails | ❌ 403 |
| DB-StorageDetailsByItemWarehouseLocation | ❌ 403 |
| CR-CampaignInvoices | ❌ 403 |
| CR-BI-CaseResponseTime | ❌ 403 |
| CR-BI-CaseInitialResponseTime | ❌ 403 |
| CR-BI-CaseResolutionTime | ❌ 403 |
| BC-PUSH-AvailabilityStockItem | ❌ 403 |
| BC-PUSH-AvailabilityTemplates | ❌ 403 |
| PM-Commitment Details by Vendor | ❌ 403 |
| PM-Project Summary | ❌ 403 |
| PM-Revised Contract vs Approved CO | ❌ 403 |
| Item Sales by Period | ❌ 403 |
| Shipment Line Tracking | ❌ 403 |

> 403s are permission gaps on `mcp-user`, not missing GIs. Grant roles in SM201010 to unlock.

### OData v4 — DAC tables (spot check, 6/10 accessible)

| Entity | Access |
|--------|--------|
| SOOrder | ✅ |
| BAccount | ✅ |
| InventoryItem | ✅ |
| GLTran | ✅ |
| Customer | ✅ |
| Vendor | ✅ |
| ARTran | ❌ 403 |
| APTran | ❌ 403 |
| INTran | ❌ 403 |
| SOLine | ❌ 403 |

> Same pattern — role gaps. Full entity list has 4704 DACs.

---

### Phase 2 — Expand Entities & Analytics

#### Blocked: Publish MCP Custom Endpoint in Acumatica
- [ ] Endpoint `MCP 1.0.0` created in SM207090 with `AR-Customers` + `SO-SalesOrder` as
      Top-Level entities — but no Publish button visible. Check:
      - Actions / gear menu on the endpoint screen
      - System > Customization > Publish Customizations (SM204505)
      Once published, add `ACU_GI_ENDPOINT=MCP` + `ACU_GI_VERSION=1.0.0` to `.env` and build
      GI-based tools for `AR-Customers` and `SO-SalesOrder`.

#### Remaining work
- [ ] AR-Customers GI tool (blocked above)
- [ ] SO-SalesOrder GI tool (blocked above)
- [ ] GL account balance tools
- [ ] Generic GI passthrough tool — query any GI by name + params
- [ ] MCP Resources exposing entity field schemas
- [ ] MCP Prompts for common analytics questions
- [ ] Pagination handling for large result sets (`$skip` loop or cursor)

### Phase 3 — Production Hardiness
- [ ] OAuth 2.0 authentication (replace cookie session)
- [ ] HTTP/SSE transport option (for remote or multi-user access)
- [ ] Rate limiting and retry with backoff
- [ ] Structured logging and observability
- [ ] Configuration file support (not just env vars)

---

## Environment Variables

```env
# Acumatica connection
ACU_BASE_URL=https://live.cloudcybercore.com/TuxtonChinaInc
ACU_USERNAME=claude-api
ACU_PASSWORD=your_password
ACU_COMPANY=TuxtonTest
ACU_ENDPOINT=Default
ACU_VERSION=25.200.001

# GI names (update if your GI has a different name)
# Optional
ACU_TIMEOUT_MS=30000
```

---

## Claude Desktop / Claude Code Integration

The MCP server config block is the same across all environments — only the config file path and `args` path differ.

```json
{
  "mcpServers": {
    "acumatica": {
      "command": "node",
      "args": ["/path/to/acu-mcp/dist/index.js"],
      "env": {
        "ACU_BASE_URL": "https://live.cloudcybercore.com/TuxtonChinaInc",
        "ACU_USERNAME": "mcp-user",
        "ACU_PASSWORD": "...",
        "ACU_COMPANY": "TuxtonTest",
        "ACU_ENDPOINT": "Default",
        "ACU_VERSION": "25.200.001",
        "ACU_CLIENT_ID": "...",
        "ACU_CLIENT_SECRET": "...",
        "ACU_TIMEOUT_MS": "30000"
      }
    }
  }
}
```

### Config file locations

| Environment | Tool | Config file |
|-------------|------|-------------|
| macOS | Claude Desktop | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| Windows | Claude Desktop | `%APPDATA%\Claude\claude_desktop_config.json` |
| Linux | Claude Desktop | `~/.config/Claude/claude_desktop_config.json` |
| macOS / Linux / WSL | Claude Code | `~/.claude/settings.json` |
| Windows | Claude Code | `%USERPROFILE%\.claude\settings.json` |

> For Claude Code, the block goes inside the top-level `"mcpServers"` key alongside any other MCP servers.
>
> For WSL: use the Linux path to the built file (e.g. `/home/huyson/develop/acu-mcp/dist/index.js`), not a Windows path.

---

## Open Questions

- [ ] Multi-company or multi-branch filtering needed for analytics?
- [ ] Any other GIs or entities to expose?
- [ ] Verified SalesOrder entity field list (from live response): OrderType, OrderNbr, Status, Date, CustomerID, Description, OrderTotal, TaxTotal, ControlTotal, RequestedOn, LastModified, CustomerOrder, ExternalRef, LocationID, WillCall, Hold, CurrencyID — add $select once fields confirmed useful

## Resolved

- [x] GI via `/GI/{name}` URL doesn't work — GIs must be published to an endpoint first (Phase 2)
- [x] `query_sales_orders` uses SalesOrder entity API instead (works immediately, same OData filtering)
- [x] API user created with all viewer roles assigned
- [x] MCP SDK 1.27.1 installed — uses `McpServer.registerTool()` + zod (not legacy `Server` + `setRequestHandler`)
- [x] Concurrent login limit hit in tests — increase max API logins for `mcp-user` in SM201010
