import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { reportDesignerFetch } from '../client/report-designer.js';

export function registerReportGetTools(server: McpServer): void {

  server.registerTool('get_report', {
    description:
      'Get the RPX XML content of an Acumatica report by name. ' +
      'Returns the latest active version by default, or a specific version if provided.',
    inputSchema: {
      reportName: z.string().describe(
        'Report file name, e.g. "SO641010" or "so641010.rpx"'
      ),
      version: z.string().optional().describe(
        'Specific version to retrieve. If omitted, returns the latest active version.'
      ),
    },
  }, async ({ reportName, version }) => {
    // Normalize: strip .rpx extension if provided
    const name = reportName.replace(/\.rpx$/i, '');

    const path = version
      ? `reports/${encodeURIComponent(name)}/${encodeURIComponent(version)}`
      : `reports/${encodeURIComponent(name)}/latestActiveVersion`;

    const response = await reportDesignerFetch(path);

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      return {
        content: [{ type: 'text' as const, text: `Failed to get report "${name}" (${response.status}): ${body}` }],
        isError: true,
      };
    }

    const rpxContent = await response.text();

    return {
      content: [{
        type: 'text' as const,
        text: rpxContent,
      }],
    };
  });
}
