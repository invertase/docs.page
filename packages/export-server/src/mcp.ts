import fs from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import * as z from "zod";
import type { Site } from "./site";

/*
 * MCP endpoint for exported sites, mirroring hosted docs.page
 * (`app/src/server/mcp/server.ts`) but reading from the exported sources.
 */

const MCP_SERVER_VERSION = "1.0.0";

/**
 * The docs.json JSON schema, generated at build time (scripts/build.ts) so the
 * server doesn't need the config parser's dependencies at runtime.
 */
let configSchemaText: string | undefined;
function configSchemaJson(): string {
  if (configSchemaText === undefined) {
    try {
      configSchemaText = fs.readFileSync(
        new URL("./config-schema.json", import.meta.url),
        "utf8",
      );
    } catch {
      configSchemaText = "{}";
    }
  }
  return configSchemaText;
}
const CONFIG_SCHEMA_URI = "docs-page://schema/config";
const ReadDocToolSchema = z.object({ path: z.string().min(1) });
const ListDocFilesToolSchema = z.object({});

function metadata(site: Site) {
  return {
    name: site.manifest.siteName,
    description:
      site.manifest.description ||
      `Documentation for ${site.manifest.siteName}.`,
  };
}

function listDocFiles(site: Site) {
  return {
    files: site.manifest.pages.map((page) => ({
      path: page.path,
      title: page.title,
      description: page.description,
    })),
  };
}

export function createMcpDescriptor(site: Site) {
  const meta = metadata(site);
  return {
    server: {
      name: meta.name,
      description: meta.description,
      version: MCP_SERVER_VERSION,
      transport: "http",
    },
    capabilities: {
      tools: {
        read_doc_page: {
          name: "read_doc_page",
          description:
            "Read the raw markdown or MDX source for a docs page in the current repository context.",
          inputSchema: ReadDocToolSchema.describe(
            "Read a docs.page markdown or MDX source file.",
          ).toJSONSchema({ io: "input", unrepresentable: "any" }),
        },
        list_doc_files: {
          name: "list_doc_files",
          description:
            "List the available `.mdx` docs pages in the current repository context.",
          inputSchema: ListDocFilesToolSchema.describe(
            "List docs.page `.mdx` pages available in the current repository context.",
          ).toJSONSchema({ io: "input", unrepresentable: "any" }),
        },
      },
      resources: [
        {
          uri: CONFIG_SCHEMA_URI,
          name: "docs-page-config-schema",
          description: "JSON schema for docs.page config files.",
          mimeType: "application/json",
        },
        ...site.skills.map((skill) => ({
          uri: skill.uri,
          name: skill.name,
          description: `Skill from ${skill.sourcePath}`,
          mimeType: "text/markdown",
        })),
      ],
      prompts: [],
    },
  };
}

function createMcpServer(site: Site) {
  const meta = metadata(site);
  const server = new McpServer(
    { name: meta.name, version: MCP_SERVER_VERSION },
    { capabilities: {}, instructions: meta.description },
  );

  server.registerResource(
    "docs-page-config-schema",
    CONFIG_SCHEMA_URI,
    {
      description: "JSON schema for docs.page config files.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.toString(),
          mimeType: "application/json",
          text: configSchemaJson(),
        },
      ],
    }),
  );

  for (const skill of site.skills) {
    server.registerResource(
      skill.name,
      skill.uri,
      {
        description: `Skill from ${skill.sourcePath}`,
        mimeType: "text/markdown",
      },
      async (uri) => ({
        contents: [
          {
            uri: uri.toString(),
            mimeType: "text/markdown",
            text: skill.content,
          },
        ],
      }),
    );
  }

  server.registerTool(
    "read_doc_page",
    {
      description:
        "Read the raw markdown or MDX source for a docs page in the current repository context.",
      inputSchema: { path: z.string().min(1) },
    } as unknown as never,
    (async (args: unknown) => {
      const { path } = ReadDocToolSchema.parse(args);
      const content = site.readDocPage(path);
      if (content === null) {
        return {
          content: [
            {
              type: "text",
              text: `No page was found matching "${path}".`,
            },
          ],
          isError: true,
        };
      }
      return { content: [{ type: "text", text: content }] };
    }) as never,
  );

  server.registerTool(
    "list_doc_files",
    {
      description:
        "List the available `.mdx` docs pages in the current repository context.",
      inputSchema: {},
    } as unknown as never,
    (async (args: unknown) => {
      ListDocFilesToolSchema.parse(args ?? {});
      return {
        content: [
          { type: "text", text: JSON.stringify(listDocFiles(site), null, 2) },
        ],
      };
    }) as never,
  );

  return server;
}

function jsonRpcError(status: number, code: number, message: string) {
  return Response.json(
    { jsonrpc: "2.0", error: { code, message }, id: null },
    { status },
  );
}

/** Handles `{basePath}/mcp`: GET descriptor, POST JSON-RPC, DELETE 405. */
export async function handleMcp(
  site: Site,
  method: string,
  request: () => Request,
  body: () => Promise<unknown>,
): Promise<Response> {
  if (method === "GET" || method === "HEAD") {
    return Response.json(createMcpDescriptor(site));
  }

  if (method === "DELETE") {
    return jsonRpcError(405, -32000, "Method not allowed.");
  }

  if (method !== "POST") {
    return jsonRpcError(405, -32000, "Method not allowed.");
  }

  const parsedBody = await body().catch(() => undefined);
  // Stateless transports can't be reused, so each request gets its own pair.
  const server = createMcpServer(site);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    return await transport.handleRequest(request(), { parsedBody });
  } finally {
    await transport.close();
    await server.close();
  }
}
