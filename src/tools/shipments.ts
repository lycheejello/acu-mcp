import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { client } from '../client/acumatica.js';

// Helper to wrap a value for Acumatica API
function v(val: unknown): { value: unknown } {
  return { value: val };
}

export function registerShipmentTools(server: McpServer): void {

  server.registerTool('query_shipments', {
    description:
      'List and filter Acumatica shipments. Use this for shipment analytics, ' +
      'tracking open or completed shipments, or finding shipments by customer or warehouse.',
    inputSchema: {
      filter: z.string().optional().describe(
        "OData $filter expression. Examples: \"Status eq 'Open'\", " +
        "\"CustomerID eq 'CUST001'\", \"ShipmentDate gt '2025-01-01'\""
      ),
      orderby: z.string().optional().describe("OData $orderby. Example: \"ShipmentDate desc\""),
      top: z.number().optional().describe('Max records to return (default 50, max 500)'),
      skip: z.number().optional().describe('Records to skip for pagination'),
    },
  }, async ({ filter, orderby, top, skip }) => {
    const params: Record<string, string> = {
      $select: 'ShipmentNbr,Type,Status,ShipmentDate,CustomerID,WarehouseID,Operation,ShippedQty,FreightPrice,ShipVia,Description',
    };

    if (filter) params['$filter'] = filter;
    if (orderby) params['$orderby'] = orderby;
    if (skip !== undefined) params['$skip'] = String(skip);
    params['$top'] = String(Math.min(top ?? 50, 500));

    const data = await client.getEntity('Shipment', params);
    const rows = Array.isArray(data) ? data : [];

    return {
      content: [{
        type: 'text' as const,
        text: `Found ${rows.length} shipment(s).\n\n${JSON.stringify(rows, null, 2)}`,
      }],
    };
  });

  server.registerTool('get_shipment', {
    description:
      'Get a single Acumatica shipment with full line item detail.',
    inputSchema: {
      shipmentNbr: z.string().describe("Shipment number, e.g. '000001'"),
      select: z.string().optional().describe(
        "Comma-separated header fields to return, e.g. \"ShipmentNbr,Status,ShipmentDate,CustomerID\". Omit for all fields."
      ),
    },
  }, async ({ shipmentNbr, select }) => {
    const params: Record<string, string> = { '$expand': 'Details' };
    if (select) params['$select'] = select;
    const data = await client.getEntityByKey(
      'Shipment',
      [shipmentNbr],
      params
    );

    return {
      content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
    };
  });

  server.registerTool('create_shipment', {
    description:
      'Create a shipment from one or more sales orders. Fetches each order\'s line details ' +
      'and builds a combined shipment with proper OrderLineNbr references. ' +
      'Use a far-future shipDate (e.g. 2026-12-31) to avoid scheduling warnings.',
    inputSchema: {
      customerID: z.string().describe("Customer ID, e.g. 'CUST001'"),
      warehouseID: z.string().describe("Warehouse ID, e.g. 'MAIN'"),
      shipDate: z.string().optional().describe("Ship date in YYYY-MM-DD format. Defaults to 2026-12-31 to avoid scheduling errors."),
      orders: z.array(z.object({
        orderType: z.string().describe("Order type, e.g. 'SO'"),
        orderNbr: z.string().describe("Order number, e.g. '000001'"),
      })).describe('Sales orders to include in the shipment'),
    },
  }, async ({ customerID, warehouseID, shipDate, orders }) => {
    // Fetch line details for each order
    const details: Record<string, unknown>[] = [];
    for (const order of orders) {
      const soData = await client.getEntityByKey(
        'SalesOrder',
        [order.orderType, order.orderNbr],
        { '$expand': 'Details' }
      ) as Record<string, unknown>;

      const soDetails = soData['Details'];
      if (Array.isArray(soDetails)) {
        for (const line of soDetails) {
          const rec = line as Record<string, unknown>;
          details.push({
            OrderType: rec['OrderType'] ?? v(order.orderType),
            OrderNbr: rec['OrderNbr'] ?? v(order.orderNbr),
            OrderLineNbr: rec['LineNbr'],
            InventoryID: rec['InventoryID'],
            ShippedQty: rec['OrderQty'],
            UOM: rec['UOM'],
          });
        }
      }
    }

    const shipment: Record<string, unknown> = {
      CustomerID: v(customerID),
      WarehouseID: v(warehouseID),
      ShipmentDate: v(shipDate ?? '2026-12-31'),
      Hold: v(true),
      Details: details,
    };

    const result = await client.putEntity('Shipment', shipment);

    return {
      content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
    };
  });

  server.registerTool('update_shipment', {
    description:
      'Update fields on an existing shipment. Can set tracking number, ship via, hold status, etc. ' +
      'ProTrackingNo must be set before confirming — it cannot be edited after confirmation.',
    inputSchema: {
      shipmentNbr: z.string().describe("Shipment number to update"),
      proTrackingNo: z.string().optional().describe("Pro tracking number"),
      shipVia: z.string().optional().describe("Ship via carrier code"),
      hold: z.boolean().optional().describe("Set hold status (true = on hold, false = released)"),
      shipDate: z.string().optional().describe("Ship date in YYYY-MM-DD format"),
    },
  }, async ({ shipmentNbr, proTrackingNo, shipVia, hold, shipDate }) => {
    const body: Record<string, unknown> = {
      ShipmentNbr: v(shipmentNbr),
    };

    if (proTrackingNo !== undefined) body['ProTrackingNo'] = v(proTrackingNo);
    if (shipVia !== undefined) body['ShipVia'] = v(shipVia);
    if (hold !== undefined) body['Hold'] = v(hold);
    if (shipDate !== undefined) body['ShipmentDate'] = v(shipDate);

    const result = await client.putEntity('Shipment', body);

    return {
      content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
    };
  });

  server.registerTool('confirm_shipment', {
    description:
      'Confirm a shipment via the ConfirmShipment action. The shipment must be released from hold ' +
      'and have a tracking number set before confirming. Polls for completion (actions are async).',
    inputSchema: {
      shipmentNbr: z.string().describe("Shipment number to confirm"),
    },
  }, async ({ shipmentNbr }) => {
    const body = {
      entity: {
        ShipmentNbr: v(shipmentNbr),
      },
    };

    const result = await client.postAction('Shipment', 'ConfirmShipment', body);

    return {
      content: [{
        type: 'text' as const,
        text: result
          ? JSON.stringify(result, null, 2)
          : `Shipment ${shipmentNbr} confirmed successfully.`,
      }],
    };
  });

  server.registerTool('create_and_confirm_shipment', {
    description:
      'Full shipment flow: create shipment from sales orders, set tracking number, release hold, ' +
      'and confirm — all in one call. This is the standard end-to-end shipment creation process.',
    inputSchema: {
      customerID: z.string().describe("Customer ID"),
      warehouseID: z.string().describe("Warehouse ID"),
      shipDate: z.string().optional().describe("Ship date (YYYY-MM-DD). Defaults to 2026-12-31."),
      orders: z.array(z.object({
        orderType: z.string().describe("Order type, e.g. 'SO'"),
        orderNbr: z.string().describe("Order number"),
      })).describe('Sales orders to include'),
      proTrackingNo: z.string().optional().describe("Pro tracking number to set before confirming"),
    },
  }, async ({ customerID, warehouseID, shipDate, orders, proTrackingNo }) => {
    const steps: string[] = [];

    // Step 1: Fetch line details for each order
    const details: Record<string, unknown>[] = [];
    for (const order of orders) {
      const soData = await client.getEntityByKey(
        'SalesOrder',
        [order.orderType, order.orderNbr],
        { '$expand': 'Details' }
      ) as Record<string, unknown>;

      const soDetails = soData['Details'];
      if (Array.isArray(soDetails)) {
        for (const line of soDetails) {
          const rec = line as Record<string, unknown>;
          details.push({
            OrderType: rec['OrderType'] ?? v(order.orderType),
            OrderNbr: rec['OrderNbr'] ?? v(order.orderNbr),
            OrderLineNbr: rec['LineNbr'],
            InventoryID: rec['InventoryID'],
            ShippedQty: rec['OrderQty'],
            UOM: rec['UOM'],
          });
        }
      }
    }

    // Step 2: Create shipment on hold
    const shipmentBody: Record<string, unknown> = {
      CustomerID: v(customerID),
      WarehouseID: v(warehouseID),
      ShipmentDate: v(shipDate ?? '2026-12-31'),
      Hold: v(true),
      Details: details,
    };

    const created = await client.putEntity('Shipment', shipmentBody) as Record<string, unknown>;
    const shipmentNbrObj = created['ShipmentNbr'] as Record<string, unknown> | undefined;
    const shipmentNbr = shipmentNbrObj?.['value'] as string;
    steps.push(`Created shipment ${shipmentNbr}`);

    // Step 3: Set tracking number if provided, then release hold
    const updateBody: Record<string, unknown> = {
      ShipmentNbr: v(shipmentNbr),
      Hold: v(false),
    };
    if (proTrackingNo) {
      updateBody['ProTrackingNo'] = v(proTrackingNo);
    }

    await client.putEntity('Shipment', updateBody);
    steps.push(`Updated shipment: hold=false${proTrackingNo ? `, tracking=${proTrackingNo}` : ''}`);

    // Step 4: Confirm shipment
    const confirmBody = {
      entity: {
        ShipmentNbr: v(shipmentNbr),
      },
    };

    await client.postAction('Shipment', 'ConfirmShipment', confirmBody);
    steps.push(`Confirmed shipment ${shipmentNbr}`);

    // Step 5: Fetch final state
    const final = await client.getEntityByKey('Shipment', [shipmentNbr], { '$expand': 'Details' });

    return {
      content: [{
        type: 'text' as const,
        text: `Shipment flow complete:\n${steps.map(s => `  - ${s}`).join('\n')}\n\n${JSON.stringify(final, null, 2)}`,
      }],
    };
  });
}
