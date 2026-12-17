import { ThemeProvider } from "next-themes";
import type { ComponentProps, ReactNode } from "react";
import { SidebarProvider } from "./components/ui/sidebar";
import { TooltipProvider } from "./components/ui/tooltip";
import { cn } from "./lib/utils";

type ThemeProviderProps = Omit<
  ComponentProps<typeof ThemeProvider>,
  "children"
>;

export type DocsShellProps = {
  /** Passed to next-themes. The hosted app uses `{ attribute: "class" }`. */
  themeProps: ThemeProviderProps;
  /** Extra classes for the root element (e.g. font variable classes). */
  className?: string;
  children: ReactNode;
};

/**
 * Root providers and layout wrapper shared by the hosted app and exports, so
 * server-rendered and hydrated trees match.
 */
export function DocsShell({ themeProps, className, children }: DocsShellProps) {
  return (
    <ThemeProvider {...themeProps}>
      <TooltipProvider>
        <SidebarProvider className="w-full">
          <div
            className={cn(
              "flex min-h-svh w-full flex-1 flex-col items-stretch overflow-x-clip font-sans",
              className,
            )}
          >
            {children}
          </div>
        </SidebarProvider>
      </TooltipProvider>
    </ThemeProvider>
  );
}
