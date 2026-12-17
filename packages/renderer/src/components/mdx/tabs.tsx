"use client";

import {
  Children,
  createContext,
  isValidElement,
  type PropsWithChildren,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRendererAdapter } from "../../adapter";
import { useDocPageContext } from "../../hooks/use-doc-page-context";
import type { DocsRequestMode } from "../../lib/docs-routing";
import { getSiteIdentity } from "../../lib/site-identity";
import {
  TabsContent,
  TabsList,
  Tabs as TabsRoot,
  TabsTrigger,
} from "../ui/tabs";

type TabDefinition = {
  label: string;
  value: string;
};

type TabProps = PropsWithChildren<{
  groupId?: string;
  defaultValue?: string;
  values?: TabDefinition[];
}>;

type TabsContextValue = {
  groups: Record<string, string>;
  onChange: (groupId: string, value: string) => void;
};

const TabsContext = createContext<TabsContextValue | undefined>(undefined);

function useTabs() {
  const context = useContext(TabsContext);

  if (!context) {
    throw new Error("useTabs must be used within a TabsProvider");
  }

  return context;
}

// Used to get the key for local storage for a selected tab group.
function getTabsKey(
  requestMode: DocsRequestMode,
  owner: string,
  repository: string,
  groupId: string,
) {
  return requestMode === "preview"
    ? `preview:tabs:${groupId}`
    : `docs.page:tabs:${owner}/${repository}:${groupId}`;
}

export function TabsProvider({ children }: PropsWithChildren) {
  const [groups, setGroups] = useState<Record<string, string>>({});

  const onChange = useCallback((groupId: string, value: string) => {
    setGroups((existing) => {
      if (existing[groupId] === value) {
        return existing;
      }

      return {
        ...existing,
        [groupId]: value,
      };
    });
  }, []);

  const contextValue = useMemo(
    () => ({ groups, onChange }),
    [groups, onChange],
  );

  return (
    <TabsContext.Provider value={contextValue}>{children}</TabsContext.Provider>
  );
}

type TabItemElementProps = {
  label?: string;
  value: string;
  children?: ReactNode;
};

type TabItemElement = ReactElement<TabItemElementProps>;

function isTabItemElement(child: ReactNode): child is TabItemElement {
  if (!isValidElement<Partial<TabItemElementProps>>(child)) {
    return false;
  }

  return typeof child.props.value === "string";
}

function getTabItems(children: ReactNode): TabItemElement[] {
  return Children.toArray(children).filter(isTabItemElement);
}

export function Tabs(props: TabProps) {
  const tabs = useTabs();
  const { route, bundle } = useDocPageContext();
  const { groupId, defaultValue, values: configuredValues, children } = props;
  const tabItems = getTabItems(children);
  const values = useMemo<TabDefinition[]>(() => {
    if (configuredValues && configuredValues.length > 0) {
      return configuredValues;
    }

    return tabItems.map((item) => ({
      label: item.props.label ?? "",
      value: item.props.value,
    }));
  }, [configuredValues, tabItems]);
  const [selected, setSelected] = useState(
    defaultValue ?? values[0]?.value ?? "",
  );
  const didRestoreFromStorage = useRef(false);
  const { runtimeMode } = useRendererAdapter();
  const storageKey = useMemo(() => {
    if (!groupId) {
      return null;
    }
    // Exports have no repository; key by site identity instead.
    if (runtimeMode !== "hosted") {
      return `docs.page:tabs:${getSiteIdentity(route, bundle).key}:${groupId}`;
    }
    return getTabsKey(
      route.requestMode,
      route.owner,
      route.repository,
      groupId,
    );
  }, [groupId, route, bundle, runtimeMode]);

  // Keep selected value valid whenever available tabs change.
  useEffect(() => {
    if (values.length === 0) {
      return;
    }

    const hasSelected = values.some((value) => value.value === selected);
    if (hasSelected) {
      return;
    }

    const hasDefaultValue = defaultValue
      ? values.some((value) => value.value === defaultValue)
      : false;
    const fallbackValue = hasDefaultValue
      ? defaultValue
      : (values[0]?.value ?? "");
    if (fallbackValue && fallbackValue !== selected) {
      setSelected(fallbackValue);
    }
  }, [defaultValue, selected, values]);

  // On mount, restore synchronized tab from local storage.
  useEffect(() => {
    if (!groupId || !storageKey || didRestoreFromStorage.current) {
      return;
    }

    didRestoreFromStorage.current = true;
    const storedValue = localStorage.getItem(storageKey);
    if (!storedValue || !values.some((value) => value.value === storedValue)) {
      return;
    }

    setSelected((current) => (current === storedValue ? current : storedValue));
    tabs.onChange(groupId, storedValue);
  }, [groupId, storageKey, tabs, values]);

  // If the selected tab is synchronized, use that value.
  const synchronized = groupId ? tabs.groups[groupId] : undefined;
  useEffect(() => {
    if (
      synchronized &&
      synchronized !== selected &&
      values.some((value) => value.value === synchronized)
    ) {
      setSelected(synchronized);
    }
  }, [selected, synchronized, values]);

  const onValueChange = (value: string) => {
    setSelected(value);

    if (groupId && storageKey) {
      localStorage.setItem(storageKey, value);
      tabs.onChange(groupId, value);
    }
  };

  if (values.length === 0) {
    return null;
  }

  return (
    <TabsRoot value={selected} onValueChange={onValueChange}>
      <TabsList variant="line">
        {values.map((value) => (
          <TabsTrigger key={value.value} value={value.value}>
            {value.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {tabItems.map((item) => (
        <TabsContent
          key={item.props.value}
          value={item.props.value}
          className="py-5 *:first:mt-0 *:last:mb-0 space-y-4"
        >
          {item}
        </TabsContent>
      ))}
    </TabsRoot>
  );
}

export function TabItem({
  label: _label,
  value: _value,
  children,
}: PropsWithChildren<{
  label?: string;
  value: string;
}>) {
  return <>{children}</>;
}
