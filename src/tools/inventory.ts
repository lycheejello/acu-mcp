import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { client } from '../client/acumatica.js';

export function registerInventoryTools(server: McpServer): void {

  server.registerTool('list_inventory_items', {
    description:
      'List Acumatica stock/inventory items. Supports OData filtering. ' +
      'Use this to explore inventory, find items by class or status, or get item lists.',
    inputSchema: {
      filter: z.string().optional().describe(
        "OData $filter expression. Examples: \"ItemStatus eq 'Active'\", " +
        "\"ItemClass eq 'FINISHED'\""
      ),
      top: z.number().optional().describe('Max records to return (default 50, max 500)'),
      skip: z.number().optional().describe('Records to skip for pagination'),
    },
  }, async ({ filter, top, skip }) => {
    const params: Record<string, string> = {
      $select: 'InventoryID,Description,ItemStatus,ItemClass,ItemType,DefaultPrice,LastCost,BaseUOM,SalesUOM,DefaultWarehouseID',
    };

    if (filter) params['$filter'] = filter;
    if (skip) params['$skip'] = String(skip);
    params['$top'] = String(Math.min(top ?? 50, 500));

    const data = await client.getEntity('StockItem', params);
    const items = Array.isArray(data) ? data : [];

    return {
      content: [{
        type: 'text',
        text: `Found ${items.length} inventory item(s).\n\n${JSON.stringify(items, null, 2)}`,
      }],
    };
  });

  server.registerTool('get_inventory_item', {
    description:
      'Get a specific Acumatica inventory item with warehouse stock quantities.',
    inputSchema: {
      inventoryID: z.string().describe('Inventory item ID / item code'),
    },
  }, async ({ inventoryID }) => {
    const data = await client.getEntityByKey(
      'StockItem',
      [inventoryID],
      { '$expand': 'WarehouseDetails,Attributes' }
    );

    return {
      content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    };
  });

  server.registerTool('create_inventory_receipt', {
    description:
      'Create and release an inventory receipt to add stock. Creates the receipt on hold, ' +
      'then releases it via the ReleaseReceipt action.',
    inputSchema: {
      description: z.string().optional().describe('Receipt description'),
      details: z.array(z.object({
        inventoryID: z.string().describe('Inventory item ID'),
        qty: z.number().describe('Quantity to receive'),
        uom: z.string().optional().describe("Unit of measure (defaults to item's base UOM)"),
        warehouseID: z.string().describe('Warehouse to receive into'),
      })).describe('Line items for the receipt'),
    },
  }, async ({ description, details }) => {
    const v = (val: unknown) => ({ value: val });

    // Build detail lines
    const lines = details.map(d => ({
      InventoryID: v(d.inventoryID),
      Qty: v(d.qty),
      ...(d.uom ? { UOM: v(d.uom) } : {}),
      WarehouseID: v(d.warehouseID),
    }));

    // Create the receipt on hold
    const receiptBody: Record<string, unknown> = {
      Hold: v(true),
      Details: lines,
    };
    if (description) receiptBody['Description'] = v(description);

    const created = await client.putEntity('InventoryReceipt', receiptBody) as Record<string, unknown>;
    const refNbrObj = created['ReferenceNbr'] as Record<string, unknown> | undefined;
    const refNbr = refNbrObj?.['value'] as string;

    // Release hold
    await client.putEntity('InventoryReceipt', {
      ReferenceNbr: v(refNbr),
      Hold: v(false),
    });

    // Release via action
    const releaseBody = {
      entity: {
        ReferenceNbr: v(refNbr),
      },
    };

    await client.postAction('InventoryReceipt', 'ReleaseReceipt', releaseBody);

    // Fetch final state
    const final = await client.getEntityByKey('InventoryReceipt', [refNbr], { '$expand': 'Details' });

    return {
      content: [{
        type: 'text' as const,
        text: `Inventory receipt ${refNbr} created and released.\n\n${JSON.stringify(final, null, 2)}`,
      }],
    };
  });
}
