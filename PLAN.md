# Acumatica MCP Server — Architecture & Development Plan

> **Purpose**: Read-only MCP server exposing Acumatica data to Claude (and other LLMs) for analytics.
> **Status**: Phase 2 in progress
> **Last updated**: 2026-03-16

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
│   │   ├── acumatica.ts      # REST API client: auth, session, GET entity, GET GI
│   │   └── odata.ts          # OData v3/v4 client: OAuth2, GI + DAC queries
│   └── tools/
│       ├── index.ts          # Aggregates and registers all tools
│       ├── sales-orders.ts   # query_sales_orders, get_sales_order
│       ├── inventory.ts      # list_inventory_items, get_inventory_item
│       ├── customers.ts      # query_customers, get_customer
│       ├── invoices.ts       # query_invoices, get_invoice
│       ├── shipments.ts      # query_shipments, get_shipment
│       ├── purchase-orders.ts# query_purchase_orders, get_purchase_order
│       └── odata.ts          # list_odata_entities, query_odata, list_odata_v4_entities, query_odata_v4
├── .env                      # Local secrets (gitignored)
├── .env.example              # Template (committed)
├── .gitignore
├── package.json
├── tsconfig.json
└── PLAN.md                   # This file
```

### Adding a New Entity (Pattern)
1. Create `src/tools/{entity}.ts` — define tools for the entity
2. Register tools in `src/tools/index.ts`
3. Add TypeScript types to `src/types/acumatica.ts`
4. No changes to core server or client needed

---

## Implemented Tools

### Sales Orders

| Tool | Description | Key Params |
|------|-------------|------------|
| `query_sales_orders` | List/filter sales orders with OData; optional line expansion and inventoryID filter | `filter`, `orderby`, `inventoryID`, `includeDetails`, `top`, `skip` |
| `get_sales_order` | Get a single SO with full line item detail | `orderType`, `orderNbr`, `select` |

### Inventory

| Tool | Description | Key Params |
|------|-------------|------------|
| `list_inventory_items` | List stock items with OData filter | `filter`, `top`, `skip` |
| `get_inventory_item` | Get a specific item with warehouse quantities and attributes | `inventoryID` |

### Customers

| Tool | Description | Key Params |
|------|-------------|------------|
| `query_customers` | List/filter customers by status, class, name, etc. | `filter`, `orderby`, `top`, `skip` |
| `get_customer` | Get a specific customer with full billing/credit detail | `customerID`, `select` |

### Invoices (AR)

| Tool | Description | Key Params |
|------|-------------|------------|
| `query_invoices` | List/filter AR invoices; optional inventoryID line filter | `filter`, `orderby`, `inventoryID`, `top`, `skip` |
| `get_invoice` | Get a single invoice with full line item detail | `type`, `referenceNbr`, `select` |

### Shipments

| Tool | Description | Key Params |
|------|-------------|------------|
| `query_shipments` | List/filter shipments by status, customer, date, etc. | `filter`, `orderby`, `top`, `skip` |
| `get_shipment` | Get a single shipment with full line item detail | `shipmentNbr`, `select` |

### Purchase Orders

| Tool | Description | Key Params |
|------|-------------|------------|
| `query_purchase_orders` | List/filter POs by vendor, status, date, etc. | `filter`, `orderby`, `top`, `skip` |
| `get_purchase_order` | Get a single PO with full line item detail | `orderType`, `orderNbr`, `select` |

### OData v3 — Generic Inquiry Passthrough

| Tool | Description | Key Params |
|------|-------------|------------|
| `list_odata_entities` | Discover all accessible Generic Inquiries via OData v3 | — |
| `query_odata` | Query any GI by name with full OData filtering | `entityName`, `filter`, `select`, `orderby`, `top`, `skip` |

### OData v4 — DAC Passthrough

| Tool | Description | Key Params |
|------|-------------|------------|
| `list_odata_v4_entities` | Discover all accessible DAC tables via OData v4 | — |
| `query_odata_v4` | Query any DAC table (SOOrder, GLTran, BAccount, etc.) | `entityName`, `filter`, `select`, `orderby`, `top`, `skip` |

---

## Development Phases

### Phase 1 — PoC ✅ Complete
- [x] Acumatica setup: API user `mcp-user` created with all viewer roles
- [x] Project scaffold: `package.json`, `tsconfig.json`, `.gitignore`, `.env`, `.env.example`
- [x] Acumatica client (`src/client/acumatica.ts`): login, logout, GET entity, GET GI
- [x] Sales Order tools: `query_sales_orders`, `get_sales_order`
- [x] Inventory tools: `list_inventory_items`, `get_inventory_item`
- [x] MCP server wiring (`src/index.ts`) with `McpServer` + stdio transport
- [x] Build clean, MCP tools/list working, all 4 tools confirmed with live data
- [x] Increase `mcp-user` concurrent API login limit in SM201010
- [x] Wire into Claude Desktop / Claude Code

---

## Entity Access Audit (mcp-user, 2026-03-16)

### OData v3 — Generic Inquiries (10/32 accessible)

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
| BI-Customers | ✅ (unlocked with admin) |
| BI-ARInvoices | ✅ (unlocked with admin) |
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
| Item Sales by Period | ❌ 403 (GI web service access not enabled) |
| Shipment Line Tracking | ❌ 403 (GI web service access not enabled) |

> Remaining 403s on `BI-*` etc. are role gaps — grant roles in SM201010 to unlock.
> `Item Sales by Period` and `Shipment Line Tracking` stay 403 even with admin — likely need "Web Service" checkbox enabled on the GI itself in SM208000.

### OData v4 — DAC tables (spot check, 6/10 accessible)

| Entity | Access |
|--------|--------|
| SOOrder | ✅ |
| BAccount | ✅ |
| InventoryItem | ✅ |
| GLTran | ✅ |
| Customer | ✅ |
| Vendor | ✅ |
| ARTran | ❌ 403 (persists even with admin — OData v4 may need separate endpoint config) |
| APTran | ❌ 403 (same) |
| INTran | ❌ 403 (same) |
| SOLine | ❌ 403 (same) |

> OData v4 DAC 403s did **not** clear with admin role — likely requires explicit DAC-level access configuration on the OData v4 endpoint in Acumatica, separate from user roles. Full entity list has 4704 DACs.

---

### OData v4 Query Notes

- **Date filters** must use `datetimeoffset` format: `TranDate gt 2026-01-01T00:00:00Z` (plain date strings return a 400)
- **GLTran is a large table** — always require a date range or module filter to avoid timeouts; also use `$select` to limit fields

---

### Phase 2 — Expand Entities & Analytics (in progress)

#### Completed
- [x] Customer tools: `query_customers`, `get_customer`
- [x] Invoice tools: `query_invoices`, `get_invoice` (with inventoryID line filter)
- [x] Shipment tools: `query_shipments`, `get_shipment`
- [x] Purchase Order tools: `query_purchase_orders`, `get_purchase_order`
- [x] OData v3 GI passthrough: `list_odata_entities`, `query_odata`
- [x] OData v4 DAC passthrough: `list_odata_v4_entities`, `query_odata_v4`
- [x] Entity access audit (see table above)

#### Remaining work
- [ ] GL account balance tools (GLTran accessible via OData v4)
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
- [ ] **`Item Sales by Period` / `Shipment Line Tracking`**: Enable "Web Service" checkbox on each GI in SM208000 — this is a per-GI setting, unrelated to user roles
- [ ] **OData v4 DACs (ARTran, APTran, INTran, SOLine)**: Still 403 even with Administrator role after token refresh — likely requires OData v4 endpoint-level or screen-level access configuration in Acumatica; investigate separately
- [ ] **Remaining `BI-*` GIs**: Grant appropriate roles in SM201010 to unlock
