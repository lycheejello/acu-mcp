import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { reportDesignerFetch } from '../client/report-designer.js';

export function registerDacListTools(server: McpServer): void {

  server.registerTool('list_dacs', {
    description:
      'List all Acumatica DAC (Data Access Class) names available for report building. ' +
      'Optionally filter by substring match.',
    inputSchema: {
      filter: z.string().optional().describe(
        'Substring to filter DAC names (case-insensitive). Example: "SOOrder" or "ARInvoice"'
      ),
    },
  }, async ({ filter }) => {
    const response = await reportDesignerFetch('reportDacInfo/dacs');

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      return {
        content: [{ type: 'text' as const, text: `Failed to list DACs (${response.status}): ${body}` }],
        isError: true,
      };
    }

    let dacs: string[] = await response.json() as string[];

    if (filter) {
      const lowerFilter = filter.toLowerCase();
      dacs = dacs.filter(name => name.toLowerCase().includes(lowerFilter));
    }

    return {
      content: [{
        type: 'text' as const,
        text: `Found ${dacs.length} DAC(s).\n\n${dacs.join('\n')}`,
      }],
    };
  });
}
