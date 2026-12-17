import type { HostedBranding } from "@docs.page/renderer/adapter";

function FooterCredits({ utmParams }: { utmParams: string }) {
  return (
    <div className="font-mono text-sm flex items-center gap-1.5">
      <a
        href={`https://docs.page?${utmParams}`}
        className="underline underline-offset-5 hover:text-foreground"
      >
        docs.page
      </a>
      <span className="text-muted-foreground">by</span>
      <a
        href={`https://invertase.io?${utmParams}`}
        className="underline underline-offset-5 hover:text-foreground"
      >
        Invertase
      </a>
      <span className="text-muted-foreground">&middot;</span>
      <a
        href="https://use.docs.page/legal/privacy"
        className="underline underline-offset-5 hover:text-foreground"
      >
        Privacy
      </a>
      <span className="text-muted-foreground">&middot;</span>
      <a
        href="https://use.docs.page/legal/terms"
        className="underline underline-offset-5 hover:text-foreground"
      >
        Terms
      </a>
    </div>
  );
}

/** docs.page branding used by the hosted renderer adapter. */
export const hostedBranding: HostedBranding = {
  // TODO: Change me when we go live!
  socialImageUrl: (params) =>
    `https://docspage-production.up.railway.app/api/og?params=${params}`,
  logoIconSrc: "/_docs.page/logo-icon.svg",
  FooterCredits,
};
