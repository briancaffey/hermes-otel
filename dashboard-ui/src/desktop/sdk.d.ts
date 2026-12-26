// Hermes Desktop provides `@hermes/plugin-sdk` at runtime: the plugin loader
// rewrites the specifier to the app's own module. Its types are not published,
// so the names this plugin imports are declared here, loosely. The contract is
// the Desktop Plugin SDK guide in the Hermes repository; under vitest,
// test/desktop-sdk-shim.tsx stands in for the module.
//
// Add a name here (and to the shim) when a file starts importing it.
declare module "@hermes/plugin-sdk" {
  import type * as React from "react";

  type Component<P = any> = React.ComponentType<P & { children?: React.ReactNode; className?: string; [prop: string]: any }>;

  /** A nanostores atom. */
  export interface Atom<T> {
    get(): T;
    set(value: T): void;
    subscribe(listener: (value: T) => void): () => void;
    listen(listener: (value: T) => void): () => void;
  }
  export interface ReadableAtom<T> {
    get(): T;
    subscribe(listener: (value: T) => void): () => void;
  }
  export function atom<T>(initial: T): Atom<T>;
  export function computed<T>(stores: ReadableAtom<any> | ReadableAtom<any>[], fn: (...values: any[]) => T): ReadableAtom<T>;
  export function useValue<T>(store: ReadableAtom<T>): T;

  /** TanStack Query v5, on the app's shared client. */
  export function useQuery<T = any>(options: {
    queryKey: readonly unknown[];
    queryFn: () => Promise<T>;
    enabled?: boolean;
    refetchInterval?: number | false | ((query: { state: { data: T | undefined } }) => number | false);
    staleTime?: number;
    gcTime?: number;
    retry?: boolean | number;
    placeholderData?: (previous: T | undefined) => T | undefined;
  }): {
    data: T | undefined;
    error: unknown;
    isLoading: boolean;
    isFetching: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
    dataUpdatedAt: number;
  };
  export const queryClient: { invalidateQueries(filter: { queryKey: readonly unknown[] }): Promise<void> };

  export const host: any;
  export const icons: Record<string, Component>;
  export function cn(...classes: any[]): string;
  export function compactNumber(n: number): string;
  export function pluginSettingsHref(pluginId: string, page?: string): string;
  export function usePortalShell(): boolean;

  export const ROUTES_AREA: string;
  export const SIDEBAR_NAV_AREA: string;
  export const PANES_AREA: string;
  export const TRANSCRIPT_DIRECTIVE_AREA: string;
  export const PALETTE_AREA: string;
  export const KEYBINDS_AREA: string;
  export const STATUSBAR_AREAS: { left: string; right: string };

  export const Button: Component;
  export const Input: Component;
  export const SearchField: Component;
  export const Select: Component;
  export const SelectTrigger: Component;
  export const SelectValue: Component;
  export const SelectContent: Component;
  export const SelectItem: Component;
  export const Switch: Component;
  export const SegmentedControl: Component;
  export const Badge: Component;
  export const Tip: Component;
  export const Popover: Component;
  export const PopoverTrigger: Component;
  export const PopoverContent: Component;
  export const DropdownMenu: Component;
  export const DropdownMenuTrigger: Component;
  export const DropdownMenuContent: Component;
  export const DropdownMenuItem: Component;
  export const DropdownMenuSeparator: Component;
  export const Loader: Component;
  export const EmptyState: Component;
  export const ErrorState: Component;
  export const CopyButton: Component;
  export const AgentOrb: Component | undefined;
  export const Codicon: Component;
  export const ListRow: Component;
  export const ToggleRow: Component;
  export const Kbd: Component;
  export const KbdGroup: Component;
}

declare module "*.css" {
  const text: string;
  export default text;
}
