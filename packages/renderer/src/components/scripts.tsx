import { useRendererAdapter } from "../adapter";
import { useDocPageContext } from "../hooks/use-doc-page-context";

/**
 * Escape a config value for use inside a single-quoted JS string in an inline
 * script. Analytics IDs (letters, digits, `-`, `_`, `.`) pass through
 * unchanged; anything else is \u-escaped so it can't end the string or the
 * script element.
 */
export function jsStringContent(value: string): string {
  return value.replace(
    /[^A-Za-z0-9_.-]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

export function Scripts() {
  const ctx = useDocPageContext();
  const { Script, plausibleDomain } = useRendererAdapter();
  const scripts = ctx.bundle.config.scripts;

  // We don't want to load the scripts in preview mode or in preview environments.
  if (ctx.route.requestMode === "preview") {
    return null;
  }

  return (
    <>
      {/* Google Tag Manager */}
      {!!scripts?.googleTagManager && (
        <>
          <Script
            id="gtm-script"
            dangerouslySetInnerHTML={{
              __html: `
                (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
                new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
                j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
                'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
                })(window,document,'script','dataLayer','${jsStringContent(scripts.googleTagManager)}');
              `,
            }}
          />
          <noscript>
            <iframe
              title="Google Tag Manager"
              src={`https://www.googletagmanager.com/ns.html?id=${encodeURIComponent(scripts.googleTagManager)}`}
              height="0"
              width="0"
              style={{ display: "none", visibility: "hidden" }}
            />
          </noscript>
        </>
      )}

      {/* Google Analytics - Only load directly if not using GTM */}
      {!!scripts?.googleAnalytics && !scripts?.googleTagManager && (
        <>
          <Script
            src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(scripts.googleAnalytics)}`}
          />
          <Script
            id="ga-script"
            dangerouslySetInnerHTML={{
              __html: `
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                gtag('js', new Date());
                gtag('config', '${jsStringContent(scripts.googleAnalytics)}');
              `,
            }}
          />
        </>
      )}

      {!!plausibleDomain && !!scripts?.plausible && (
        <Script
          async
          defer
          data-domain={plausibleDomain}
          src={
            typeof scripts.plausible === "boolean"
              ? "https://plausible.io/js/script.js"
              : scripts.plausible
          }
        />
      )}
    </>
  );
}
