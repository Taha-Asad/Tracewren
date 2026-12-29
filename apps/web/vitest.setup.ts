import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";
import React from "react";

// In-memory Storage polyfill (Node v26 shadows jsdom localStorage with an unconfigured stub)
function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(String(key), String(value));
    },
  };
}

const memoryLocalStorage = createMemoryStorage();
const memorySessionStorage = createMemoryStorage();

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  writable: true,
  value: memoryLocalStorage,
});
Object.defineProperty(globalThis, "sessionStorage", {
  configurable: true,
  writable: true,
  value: memorySessionStorage,
});

// Polyfills required by Mantine v9 in jsdom
if (typeof window !== "undefined") {
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    writable: true,
    value: memoryLocalStorage,
  });
  Object.defineProperty(window, "sessionStorage", {
    configurable: true,
    writable: true,
    value: memorySessionStorage,
  });

  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }

  if (typeof window.ResizeObserver === "undefined") {
    class ResizeObserverMock {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    window.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
    globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
  }

  if (typeof window.IntersectionObserver === "undefined") {
    class IntersectionObserverMock {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    }
    window.IntersectionObserver = IntersectionObserverMock as unknown as typeof IntersectionObserver;
    globalThis.IntersectionObserver = IntersectionObserverMock as unknown as typeof IntersectionObserver;
  }

  if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }

  // Autosizing textareas wait for fonts, which jsdom does not have
  if (!document.fonts) {
    Object.defineProperty(document, "fonts", { configurable: true, value: { addEventListener: () => {}, removeEventListener: () => {}, ready: Promise.resolve() } });
  }

  // Always replace URL.createObjectURL/revokeObjectURL (Vitest's default jsdom Blob shim crashes on Node 26 Blobs)
  URL.createObjectURL = () => "blob:mock-url";
  URL.revokeObjectURL = () => {};

  if (!navigator.clipboard) {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      writable: true,
      value: {
        writeText: async () => undefined,
        readText: async () => "",
      },
    });
  }
}

// Default Next.js router & navigation mocks (tests can override per-case via vi.mocked)
export const mockPush = vi.fn();
export const mockReplace = vi.fn();
export const mockBack = vi.fn();
export const mockRefresh = vi.fn();
export const mockRedirect = vi.fn();
export let mockSearchParams = new URLSearchParams();
export let mockParams: Record<string, string> = {};
export let mockPathname = "/";

export function setMockSearchParams(query: string) {
  mockSearchParams = new URLSearchParams(query);
}
export function setMockParams(params: Record<string, string>) {
  mockParams = params;
}
export function setMockPathname(pathname: string) {
  mockPathname = pathname;
}

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    back: mockBack,
    refresh: mockRefresh,
    prefetch: vi.fn(),
  }),
  useSearchParams: () => mockSearchParams,
  usePathname: () => mockPathname,
  useParams: () => mockParams,
  redirect: (...args: unknown[]) => mockRedirect(...args),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string | { pathname?: string };
    children: React.ReactNode;
    [key: string]: unknown;
  }) =>
    React.createElement(
      "a",
      { href: typeof href === "string" ? href : href?.pathname || "#", ...rest },
      children,
    ),
}));

vi.mock("next/image", () => ({
  default: ({
    src,
    alt,
    ...rest
  }: {
    src: string;
    alt: string;
    [key: string]: unknown;
  }) => {
    const cleanProps = { ...rest };
    delete cleanProps.priority;
    delete cleanProps.fill;
    delete cleanProps.unoptimized;
    return React.createElement("img", { src, alt, ...cleanProps });
  },
}));
