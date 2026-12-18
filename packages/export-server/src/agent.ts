import type { IncomingMessage } from "node:http";
import { createAgentUIStreamResponse, stepCountIs, ToolLoopAgent } from "ai";
import { createBashTool } from "bash-tool";
import { Bash } from "just-bash";
import {
  RateLimiterMemory,
  RateLimiterRedis,
  RateLimiterRes,
} from "rate-limiter-flexible";
import { z } from "zod";
import {
  AGENT_PROVIDERS,
  type AgentProvider,
  getModelForProvider,
  getProvider,
} from "./providers";
import { type SessionConfig, verifySession } from "./session";
import type { Site } from "./site";

/*
 * Ask AI for exported sites, mirroring hosted docs.page
 * (`app/src/app/api/agent/route.ts`) with the provider and key from env vars
 * and the docs read from the exported sources.
 */

const AgentRequestSchema = z.object({ messages: z.array(z.any()).min(1) });
const RATE_LIMIT_DURATION_SECONDS = 60 * 60;

const systemInstructions = (siteName: string, basePath: string) =>
  `You are a documentation agent helping users of the ${siteName} documentation with their questions.

You have access to all of the documentation as raw MDX files. The docs are mounted in the sandbox under \`/docs\` (for example \`/docs/index.mdx\`). Use the bash tool to search the documentation and answer their question.

**Important**:

- Always use the bash tool to search the documentation for information. You must always call the tool until completing the task.
- If the user asks you a question unrelated to documentation, refuse to answer and revert the conversation back to the user about helping with documentation.

You have access to bash commands, such as:

- tree - output the directory structure of the documentation files
- ls - list the files in the documentation
- cat - read the contents of a file
- grep - search the contents of a file for a string
- find - search the documentation for a file

When referencing files, always provide the relative URL to the file as markdown links, for example:
1. /docs/index.mdx -> [Documentation](${basePath || "/"})
2. /docs/getting-started/index.mdx -> [Getting Started](${basePath}/getting-started)
`;

export type AgentRuntime = {
  provider: AgentProvider;
  apiKey: string;
  session: SessionConfig;
  ipLimiter: RateLimiterMemory | RateLimiterRedis;
  siteLimiter: RateLimiterMemory | RateLimiterRedis;
  limits: { ip: number; repo: number };
  /** Number of trusted proxies in front of the server (0 = none). */
  trustedProxies: number;
};

type RedisLike = unknown;

export function readAgentProvider(
  env: NodeJS.ProcessEnv,
): { provider: AgentProvider; apiKey: string } | null {
  const provider = env.AGENT_PROVIDER?.trim().toLowerCase();
  const apiKey = env.AGENT_API_KEY?.trim();
  if (!provider || !apiKey) {
    return null;
  }
  if (!(AGENT_PROVIDERS as readonly string[]).includes(provider)) {
    throw new Error(
      `AGENT_PROVIDER must be one of ${AGENT_PROVIDERS.join(", ")}.`,
    );
  }
  return { provider: provider as AgentProvider, apiKey };
}

export function createLimiters(
  site: Site,
  redisClient: RedisLike | null,
): Pick<AgentRuntime, "ipLimiter" | "siteLimiter" | "limits"> {
  const limits = site.manifest.config.agent.limits;
  const make = (points: number) =>
    redisClient
      ? new RateLimiterRedis({
          storeClient: redisClient,
          useRedisPackage: true,
          points,
          duration: RATE_LIMIT_DURATION_SECONDS,
          // Fall back to memory if Redis becomes unreachable.
          insuranceLimiter: new RateLimiterMemory({
            points,
            duration: RATE_LIMIT_DURATION_SECONDS,
          }),
        })
      : new RateLimiterMemory({
          points,
          duration: RATE_LIMIT_DURATION_SECONDS,
        });
  return {
    ipLimiter: make(limits.ip),
    siteLimiter: make(limits.repo),
    limits,
  };
}

/**
 * The client's IP. Behind N trusted proxies, each proxy appends the address it
 * received the request from, so the client is the Nth entry from the right;
 * entries further left are client-supplied and can't be trusted.
 */
export function clientIp(req: IncomingMessage, trustedProxies: number) {
  if (trustedProxies > 0) {
    const entries = String(req.headers["x-forwarded-for"] ?? "")
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
    const candidate = entries[entries.length - trustedProxies];
    if (candidate) return candidate;
  }
  return req.socket.remoteAddress ?? null;
}

/** Parse TRUST_PROXY: unset/0 = no proxy, 1 (or "true") = one proxy, N = N proxies. */
export function parseTrustProxy(value: string | undefined): number {
  const trimmed = value?.trim().toLowerCase() ?? "";
  if (trimmed === "true") return 1;
  const count = Number.parseInt(trimmed, 10);
  return Number.isInteger(count) && count > 0 ? count : 0;
}

async function consume(
  limiter: RateLimiterMemory | RateLimiterRedis,
  key: string,
  exceededMessage: string,
): Promise<{ res: RateLimiterRes } | { response: Response }> {
  try {
    return { res: await limiter.consume(key, 1) };
  } catch (error) {
    if (error instanceof RateLimiterRes) {
      return {
        response: Response.json({ error: exceededMessage }, { status: 429 }),
      };
    }
    return {
      response: Response.json(
        { error: "Unable to rate limit request." },
        { status: 500 },
      ),
    };
  }
}

const resetAt = (res: RateLimiterRes) =>
  String(Math.round((Date.now() + res.msBeforeNext) / 1000));

export async function handleAgent(
  site: Site,
  runtime: AgentRuntime,
  req: IncomingMessage,
  body: () => Promise<unknown>,
): Promise<Response> {
  const session = await verifySession(runtime.session, req);
  if (!session.ok) {
    return Response.json({ error: session.error }, { status: session.status });
  }

  const parsed = AgentRequestSchema.safeParse(await body().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }

  const ip = clientIp(req, runtime.trustedProxies);
  if (!ip) {
    return Response.json(
      { error: "Unable to determine request origin." },
      { status: 400 },
    );
  }

  const ipLimit = await consume(runtime.ipLimiter, ip, "Rate limit exceeded.");
  if ("response" in ipLimit) return ipLimit.response;

  const siteLimit = await consume(
    runtime.siteLimiter,
    "site:hourly",
    "Site agent hourly rate limit exceeded.",
  );
  if ("response" in siteLimit) return siteLimit.response;

  const instance = getProvider(runtime.provider, runtime.apiKey);
  const modelName =
    site.manifest.config.agent.models?.[runtime.provider] ??
    getModelForProvider(runtime.provider);
  if (!instance || !modelName) {
    return Response.json({ error: "Invalid provider." }, { status: 400 });
  }

  // A fresh sandbox per request, so one visitor's commands can't affect another's.
  const sandbox = new Bash({ files: { ...site.agentFiles } });
  const bashToolkit = await createBashTool({ destination: "/docs", sandbox });

  const agent = new ToolLoopAgent({
    model: instance(modelName),
    instructions: systemInstructions(
      site.manifest.siteName,
      site.manifest.basePath,
    ),
    tools: { bash: bashToolkit.tools.bash as never },
    stopWhen: stepCountIs(20),
  });

  return createAgentUIStreamResponse({
    agent,
    uiMessages: parsed.data.messages,
    headers: {
      "X-RateLimit-Limit": String(runtime.limits.ip),
      "X-RateLimit-Remaining": String(ipLimit.res.remainingPoints),
      "X-RateLimit-Reset": resetAt(ipLimit.res),
      "X-Site-RateLimit-Hourly-Limit": String(runtime.limits.repo),
      "X-Site-RateLimit-Hourly-Remaining": String(
        siteLimit.res.remainingPoints,
      ),
      "X-Site-RateLimit-Hourly-Reset": resetAt(siteLimit.res),
    },
  });
}
