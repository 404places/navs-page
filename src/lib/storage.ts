import type { NavGroup, NavItem, NavSortMode } from "@/data/types";

const STORAGE_PREFIX = "nav_clicks_";

export interface ClickData {
  clickCount: number;
  lastClickedAt?: number;
}

/**
 * Record a click for a specific nav item ID
 */
export function recordClick(id: string): void {
  if (typeof window === "undefined") return;

  try {
    const key = `${STORAGE_PREFIX}${id}`;
    const rawData = localStorage.getItem(key);
    let data: ClickData = { clickCount: 0 };

    if (rawData) {
      data = JSON.parse(rawData);
    }

    data.clickCount += 1;
    data.lastClickedAt = Date.now();

    localStorage.setItem(key, JSON.stringify(data));
  } catch (error) {
    console.error("Failed to record click:", error);
  }
}

/**
 * Retrieve all click counts as a map of ID to count
 */
export function getClickCounts(): Record<string, number> {
  if (typeof window === "undefined") return {};

  const counts: Record<string, number> = {};
  
  try {
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(STORAGE_PREFIX)) {
          const id = key.substring(STORAGE_PREFIX.length);
          const rawData = localStorage.getItem(key);
          if (rawData) {
            const data: ClickData = JSON.parse(rawData);
            counts[id] = data.clickCount || 0;
          }
        }
      }
  } catch (error) {
    console.error("Failed to get click counts:", error);
  }

  return counts;
}

/**
 * 自动模式按点击次数排序；手动模式严格按用户保存的顺序排序。
 */
export function sortNavItems(
  items: NavItem[],
  clickCounts: Record<string, number>,
  sortMode: NavSortMode = "frequency",
): NavItem[] {
  return [...items].sort((a, b) => {
    const orderA = a.defaultOrder ?? 999;
    const orderB = b.defaultOrder ?? 999;

    if (sortMode === "manual") {
      return orderA - orderB;
    }

    const clicksA = clickCounts[a.id] || 0;
    const clicksB = clickCounts[b.id] || 0;

    // 自动模式优先展示点击次数更多的卡片。
    if (clicksA !== clicksB) {
      return clicksB - clicksA;
    }

    // 点击次数相同时回退到默认顺序。
    return orderA - orderB;
  });
}

export function reorderNavItems(
  items: NavItem[],
  activeId: string,
  overId: string | null,
): NavItem[] | null {
  if (!overId || activeId === overId) return null;

  const oldIndex = items.findIndex(item => item.id === activeId);
  const newIndex = items.findIndex(item => item.id === overId);
  if (oldIndex < 0 || newIndex < 0) return null;

  const reorderedItems = [...items];
  const [activeItem] = reorderedItems.splice(oldIndex, 1);
  reorderedItems.splice(newIndex, 0, activeItem);

  return reorderedItems.map((item, index) => ({
    ...item,
    defaultOrder: index,
  }));
}

// =========== Custom Items ===========

const CUSTOM_ITEMS_KEY = "nav_custom_items";

/**
 * Retrieve custom added nav items from localStorage
 */
export function getCustomItems(): NavItem[] {
  if (typeof window === "undefined") return [];
  try {
    const rawData = localStorage.getItem(CUSTOM_ITEMS_KEY);
    if (rawData) {
      return JSON.parse(rawData) as NavItem[];
    }
  } catch (error) {
    console.error("Failed to get custom items:", error);
  }
  return [];
}

/**
 * Add a custom nav item to localStorage
 */
export function addCustomItem(item: NavItem): void {
  if (typeof window === "undefined") return;
  try {
    const items = getCustomItems();
    items.push(item);
    localStorage.setItem(CUSTOM_ITEMS_KEY, JSON.stringify(items));
  } catch (error) {
    console.error("Failed to add custom item:", error);
  }
}

/**
 * Update an existing custom nav item in localStorage
 */
export function updateCustomItem(updatedItem: NavItem): void {
  if (typeof window === "undefined") return;
  try {
    const items = getCustomItems();
    const index = items.findIndex((i) => i.id === updatedItem.id);
    if (index > -1) {
      items[index] = updatedItem;
    } else {
      items.push(updatedItem);
    }
    localStorage.setItem(CUSTOM_ITEMS_KEY, JSON.stringify(items));
  } catch (error) {
    console.error("Failed to update custom item:", error);
  }
}

/**
 * Remove a custom nav item from localStorage
 */
export function deleteCustomItem(id: string): void {
  if (typeof window === "undefined") return;
  try {
    let items = getCustomItems();
    items = items.filter((i) => i.id !== id);
    localStorage.setItem(CUSTOM_ITEMS_KEY, JSON.stringify(items));
  } catch (error) {
    console.error("Failed to delete custom item:", error);
  }
}

// =========== Custom Groups ===========

const CUSTOM_GROUPS_KEY = "nav_custom_groups";

/**
 * Retrieve custom groups from localStorage
 */
export function getCustomGroups(): NavGroup[] {
  if (typeof window === "undefined") return [];
  try {
    const rawData = localStorage.getItem(CUSTOM_GROUPS_KEY);
    if (rawData) {
      return JSON.parse(rawData) as NavGroup[];
    }
  } catch (error) {
    console.error("Failed to get custom groups:", error);
  }
  return [];
}

/**
 * Save custom groups to localStorage
 */
export function saveCustomGroups(groups: NavGroup[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CUSTOM_GROUPS_KEY, JSON.stringify(groups));
  } catch (error) {
    console.error("Failed to save custom groups:", error);
  }
}

// =========== Remote Sync ===========

/**
 * Sync custom items AND groups to remote KV via API
 */
export async function syncToRemote(items: NavItem[], token?: string, groups?: NavGroup[]): Promise<boolean> {
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
    
    const payload: { items: NavItem[]; groups?: NavGroup[] } = { items };
    if (groups) {
      payload.groups = groups;
    }

    const res = await fetch("/api/nav", {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch (error) {
    console.error("Failed to sync to remote:", error);
    return false;
  }
}

/**
 * Fetch remote custom items AND groups from KV via API
 */
export async function fetchRemoteData(): Promise<{ items: NavItem[]; groups: NavGroup[] }> {
  try {
    const res = await fetch("/api/nav");
    if (res.ok) {
      const data = await res.json();
      return {
        items: Array.isArray(data.items) ? data.items : [],
        groups: Array.isArray(data.groups) ? data.groups : [],
      };
    }
  } catch (error) {
    console.error("Failed to fetch remote data:", error);
  }
  return { items: [], groups: [] };
}

// Keep backward-compatible alias
export async function fetchRemoteItems(): Promise<NavItem[]> {
  const { items } = await fetchRemoteData();
  return items;
}
