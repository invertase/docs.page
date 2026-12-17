import { type Command, InvalidArgumentError, Option } from "commander";

export type ExportCommandOptions = {
  mode: "static" | "server";
  out: string;
  force?: boolean;
  basePath?: string;
  siteUrl?: string;
  ref?: string;
  ghAuth?: string;
  serve?: boolean;
  port: number;
  googleFonts: boolean;
};

function parsePort(value: string) {
  const port = Number.parseInt(value, 10);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new InvalidArgumentError("Must be a valid TCP port.");
  }
  return port;
}

/**
 * Registers `docs export`. The implementation is loaded lazily so the React
 * renderer is only loaded when the command runs.
 */
export function registerExportCommand(program: Command) {
  program
    .command("export")
    .description(
      "Build your documentation as a self-hostable static site or container",
    )
    .argument(
      "[source]",
      "GitHub repository to export: owner/repo, owner/repo@ref, owner/repo~ref or owner/repo#123 (defaults to the current directory)",
    )
    .addOption(
      new Option("--mode <mode>", "Output mode")
        .choices(["static", "server"])
        .default("static"),
    )
    .option("--out <dir>", "Output directory", "./dist")
    .option("--force", "Overwrite a non-empty output directory without asking")
    .option(
      "--base-path <path>",
      "URL path prefix when hosting under a subpath (e.g. /my-repo)",
    )
    .option(
      "--site-url <url>",
      "Public origin of the site (e.g. https://docs.example.com); enables sitemap.xml and absolute links",
    )
    .option("--ref <git-ref>", "Export a git ref of the current repository")
    .option(
      "--gh-auth <token>",
      "GitHub token for private repositories (defaults to GITHUB_TOKEN, then the GitHub CLI)",
    )
    .option("--serve", "Serve the output locally after building")
    .option("--port <number>", "Port for --serve", parsePort, 4173)
    .option(
      "--no-google-fonts",
      "Don't load fonts from Google Fonts (use system fonts instead)",
    )
    .action(
      async (source: string | undefined, options: ExportCommandOptions) => {
        const { runExport } = await import("./run");
        await runExport(source, options);
      },
    );
}
