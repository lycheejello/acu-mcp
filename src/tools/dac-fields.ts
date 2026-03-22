import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { reportDesignerFetch } from '../client/report-designer.js';

export function registerDacFieldsTools(server: McpServer): void {

  server.registerTool('get_dac_fields', {
    description:
      'Get field names and types for an Acumatica DAC (Data Access Class). ' +
      'Use list_dacs first to find the full DAC name.',
    inputSchema: {
      dacName: z.string().describe(
        'Full DAC name, e.g. "PX.Objects.SO.SOOrder" or "PX.Objects.AR.ARInvoice"'
      ),
    },
  }, async ({ dacName }) => {
    const response = await reportDesignerFetch('reportDacInfo/dacFields', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dacName),
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      return {
        content: [{ type: 'text' as const, text: `Failed to get fields for "${dacName}" (${response.status}): ${body}` }],
        isError: true,
      };
    }

    const fields = await response.json();
    const fieldArray = Array.isArray(fields) ? fields : [];

    return {
      content: [{
        type: 'text' as const,
        text: `DAC: ${dacName}\nFields: ${fieldArray.length}\n\n${JSON.stringify(fieldArray, null, 2)}`,
      }],
    };
  });
}
