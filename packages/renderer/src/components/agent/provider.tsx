import Cookies from "js-cookie";
import {
  createContext,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useCallback,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { useRendererAdapter } from "../../adapter";
import { useDocPageContext } from "../../hooks/use-doc-page-context";
import {
  getAgentPanelCookieName,
  getAgentPanelCookieNameForKey,
  getAgentPanelCookiePath,
} from "../../lib/agent-panel-state";
import { getSiteIdentity } from "../../lib/site-identity";

type AgentPanelContextValue = {
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  toggle: () => void;
};

export const AgentPanelContext = createContext<AgentPanelContextValue | null>(
  null,
);

export function AgentPanelProvider({ children }: { children: ReactNode }) {
  const { meta, bundle, route } = useDocPageContext();
  const { runtimeMode } = useRendererAdapter();
  const [open, setOpenState] = useState(
    () => meta.hasAgent && meta.initialAgentPanelOpen,
  );
  const cookieName = useMemo(
    () =>
      runtimeMode === "hosted"
        ? getAgentPanelCookieName(bundle.source.owner, bundle.source.repository)
        : getAgentPanelCookieNameForKey(getSiteIdentity(route, bundle).key),
    [runtimeMode, bundle, route],
  );
  const cookiePath = useMemo(() => getAgentPanelCookiePath(route), [route]);

  const setOpen = useCallback<Dispatch<SetStateAction<boolean>>>(
    (value) => {
      setOpenState((previous) => {
        const nextOpen = typeof value === "function" ? value(previous) : value;
        Cookies.set(cookieName, nextOpen ? "1" : "0", {
          expires: 365,
          path: cookiePath,
          sameSite: "lax",
        });
        return nextOpen;
      });
    },
    [cookieName, cookiePath],
  );

  useLayoutEffect(() => {
    setOpenState(meta.hasAgent && meta.initialAgentPanelOpen);
  }, [meta.hasAgent, meta.initialAgentPanelOpen]);

  const toggle = useCallback(() => {
    setOpen((previous) => !previous);
  }, [setOpen]);

  useHotkeys(
    "mod+i",
    (event) => {
      event.preventDefault();
      toggle();
    },
    { enableOnFormTags: true, enabled: meta.hasAgent },
  );

  const value = useMemo<AgentPanelContextValue>(
    () => ({ open, setOpen, toggle }),
    [open, setOpen, toggle],
  );

  return (
    <AgentPanelContext.Provider value={value}>
      {children}
    </AgentPanelContext.Provider>
  );
}
