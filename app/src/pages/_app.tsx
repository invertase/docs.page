import { DocsShell } from "@docs.page/renderer/shell";
import type { AppProps } from "next/app";
import "@/styles/globals.css";
import "streamdown/styles.css";
import { fonts } from "@/lib/fonts";

const fontVariableClasses = Object.values(fonts).map((font) => font.variable);
const themeProps = { attribute: "class" } as const;

export default function App({ Component, pageProps }: AppProps) {
  return (
    <DocsShell
      themeProps={themeProps}
      className={fontVariableClasses.join(" ")}
    >
      <Component {...pageProps} />
    </DocsShell>
  );
}
