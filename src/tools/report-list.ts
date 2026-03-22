import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { reportDesignerFetch } from '../client/report-designer.js';

export function registerReportListTools(server: McpServer): void {

  server.registerTool('list_reports', {
    description:
      'List all Acumatica report file names from the Report Designer API. ' +
      'Optionally filter by substring match. Returns report names only.',
    inputSchema: {
      filter: z.string().optional().describe(
        'Substring to filter report names (case-insensitive). Example: "SO64" or "AR6"'
      ),
    },
  }, async ({ filter }) => {
    const response = await reportDesignerFetch('reports');

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      return {
        content: [{ type: 'text' as const, text: `Failed to list reports (${response.status}): ${body}` }],
        isError: true,
      };
    }

    let reports: string[] = await response.json() as string[];

    if (filter) {
      const lowerFilter = filter.toLowerCase();
      reports = reports.filter(name => name.toLowerCase().includes(lowerFilter));
    }

    return {
      content: [{
        type: 'text' as const,
        text: `Found ${reports.length} report(s).\n\n${reports.join('\n')}`,
      }],
    };
  });
}
