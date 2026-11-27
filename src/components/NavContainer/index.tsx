"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { NavGroup, NavItem } from "@/data/types";
import {
  getClickCounts,
  recordClick,
  reorderNavItems,
  sortNavItems,
  getCustomItems,
  addCustomItem,
  updateCustomItem,
  getCustomGroups,
  saveCustomGroups,
  syncToRemote,
  fetchRemoteData,
} from "@/lib/storage";
import GroupSection from "@/components/GroupSection";
import AddCardModal from "@/components/AddCardModal";
import GroupModal from "@/components/GroupModal";
import SortableTab from "@/components/SortableTab";
import SortableCard from "@/components/SortableCard";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  horizontalListSortingStrategy,
  rectSortingStrategy,
} from "@dnd-kit/sortable";

interface NavContainerProps {
  groups: NavGroup[];
  items: NavItem[];
}

export default function NavContainer({ groups: defaultGroups, items }: NavContainerProps) {
  const [clickCounts, setClickCounts] = useState<Record<string, number>>({});
  const [customItems, setCustomItems] = useState<NavItem[]>([]);
  const [customGroups, setCustomGroups] = useState<NavGroup[]>([]);
  const [isMounted, setIsMounted] = useState(false);
  const [hasPendingChanges, setHasPendingChanges] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");

  // Card modal
  const [isCardModalOpen, setIsCardModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<NavItem | null>(null);

  // Group modal
  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<NavGroup | null>(null);

  // Tab State
  const [activeTab, setActiveTab] = useState<string>("");

  // Theme
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [prevTheme, setPrevTheme] = useState<"light" | "dark" | null>(null);

  // Admin / JWT logic
  const [isAdmin, setIsAdmin] = useState(false);
  const [jwtToken, setJwtToken] = useState("");
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authPassword, setAuthPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [isAuthenticating, setIsAuthenticating] = useState(false);

  // Merge groups
  const mergedGroups = (() => {
    const map = new Map<string, NavGroup>();
    defaultGroups.forEach(g => map.set(g.id, g));
    customGroups.forEach(g => map.set(g.id, g));
    return Array.from(map.values())
      .filter(g => !g.isDeleted)
      .sort((a, b) => (a.defaultOrder ?? 999) - (b.defaultOrder ?? 999));
  })();

  // DND Sensors (require 5px movement to start drag, allowing clicks)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEndGroups = (event: DragEndEvent) => {
    const { active, over } = event;
    if (active.id !== over?.id) {
      const oldIndex = mergedGroups.findIndex((g) => g.id === active.id);
      const newIndex = mergedGroups.findIndex((g) => g.id === over?.id);
      const newArray = arrayMove(mergedGroups, oldIndex, newIndex);
      // Update defaultOrder and save to customGroups overrides
      const updatedGroups = newArray.map((g, idx) => ({ ...g, defaultOrder: idx }));
      // Actually we just want to save the modified copies to customGroups
      const nextCustomGroups = [...customGroups];
      updatedGroups.forEach(updatedGrp => {
        const idx = nextCustomGroups.findIndex(cg => cg.id === updatedGrp.id);
        if (idx > -1) nextCustomGroups[idx] = updatedGrp;
        else nextCustomGroups.push(updatedGrp);
      });
      setCustomGroups(nextCustomGroups);
      saveCustomGroups(nextCustomGroups);
      setHasPendingChanges(true);
    }
  };

  useEffect(() => {
    if (mergedGroups.length > 0 && !activeTab) {
      const savedTab = localStorage.getItem("nav_active_tab");
      const isValid = savedTab && mergedGroups.some(g => g.id === savedTab);
      setActiveTab(isValid ? savedTab : mergedGroups[0].id);
    }
  }, [mergedGroups, activeTab]);

  useEffect(() => {
    if (activeTab) {
      localStorage.setItem("nav_active_tab", activeTab);
    }
  }, [activeTab]);

  useEffect(() => {
    // Init theme
    const saved = localStorage.getItem("nav_theme");
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

    const applyTheme = (isDark: boolean) => {
      const t = isDark ? "dark" : "light";
      setTheme(t);
      document.documentElement.setAttribute("data-theme", t);
    };

    if (saved === "dark" || saved === "light") {
      applyTheme(saved === "dark");
    } else {
      applyTheme(mediaQuery.matches);
    }

    // Listen to system theme changes
    const handleChange = (e: MediaQueryListEvent) => {
      if (!localStorage.getItem("nav_theme")) {
        applyTheme(e.matches);
      }
    };
    mediaQuery.addEventListener("change", handleChange);

    setClickCounts(getClickCounts());
    
    const token = localStorage.getItem("nav_token");
    if (token) { setJwtToken(token); setIsAdmin(true); }
    
    setCustomItems(getCustomItems());
    setCustomGroups(getCustomGroups());
    setIsMounted(true);

    // Fetch remote data (items + groups)
    fetchRemoteData().then(({ items: remoteItems, groups: remoteGroups }) => {
      if (remoteItems && remoteItems.length > 0) {
        setCustomItems(remoteItems);
        localStorage.setItem("nav_custom_items", JSON.stringify(remoteItems));
      }
      if (remoteGroups && remoteGroups.length > 0) {
        setCustomGroups(remoteGroups);
        saveCustomGroups(remoteGroups);
      }
    });

    return () => {
      mediaQuery.removeEventListener("change", handleChange);
    };
  }, []);

  const handleManualSync = useCallback(async () => {
    setIsSyncing(true);
    setSyncMessage("");
    const ok = await syncToRemote(customItems, jwtToken, customGroups);
    setIsSyncing(false);
    if (ok) {
      setHasPendingChanges(false);
      setSyncMessage("✓ 同步成功");
      setTimeout(() => setSyncMessage(""), 3000);
    } else {
      setSyncMessage("✗ 同步失败");
      setTimeout(() => setSyncMessage(""), 5000);
    }
  }, [customGroups, customItems, jwtToken]);

  // Set up 1 minute debounced auto-sync when changes occur
  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (hasPendingChanges && isAdmin) {
      timer = setTimeout(() => {
        handleManualSync();
      }, 60000); // 60 seconds
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [handleManualSync, hasPendingChanges, isAdmin]);

  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    setPrevTheme(theme);
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("nav_theme", next);

    // Clear prev theme after sequence finishes (fall 0.3s + delay 0.25s + pop 0.4s)
    setTimeout(() => setPrevTheme(null), 800);
  };

  // ——— Card CRUD (local only, no auto sync) ———
  const openAddCardModal = () => { setEditingItem(null); setIsCardModalOpen(true); };
  const openEditCardModal = (item: NavItem) => { setEditingItem(item); setIsCardModalOpen(true); };

  const handleAddCard = (newItemProps: Omit<NavItem, "id">) => {
    const newItem: NavItem = {
      ...newItemProps,
      id: `custom_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
    };
    addCustomItem(newItem);
    setCustomItems(prev => [...prev, newItem]);
    setHasPendingChanges(true);
  };

  const handleUpdateCard = (updatedItem: NavItem) => {
    updateCustomItem(updatedItem);
    setCustomItems(prev => {
      const next = [...prev];
      const idx = next.findIndex(i => i.id === updatedItem.id);
      if (idx > -1) next[idx] = updatedItem; else next.push(updatedItem);
      return next;
    });
    setHasPendingChanges(true);
  };

  const handleDeleteCard = (id: string) => {
    if (window.confirm("确定要删除这个导航项吗？")) {
      const isDefault = items.some(i => i.id === id);
      let nextItems = [...customItems];
      if (isDefault) {
        const itemToMark = allItemsMap.get(id);
        if (itemToMark) {
          const marked = { ...itemToMark, isDeleted: true };
          const idx = nextItems.findIndex(i => i.id === id);
          if (idx > -1) nextItems[idx] = marked; else nextItems.push(marked);
        }
      } else {
        nextItems = nextItems.filter(item => item.id !== id);
      }
      setCustomItems(nextItems);
      localStorage.setItem("nav_custom_items", JSON.stringify(nextItems));
      setHasPendingChanges(true);
    }
  };

  const handleCardClick = (item: NavItem) => { recordClick(item.id); };

  // ——— Group CRUD (local only, no auto sync) ———
  const openAddGroupModal = () => { setEditingGroup(null); setIsGroupModalOpen(true); };
  const openEditGroupModal = (group: NavGroup) => { setEditingGroup(group); setIsGroupModalOpen(true); };

  const handleSaveGroup = (group: NavGroup) => {
    const existingGroup = mergedGroups.find(current => current.id === group.id);
    const groupToSave: NavGroup = { ...existingGroup, ...group };
    const next = [...customGroups];
    const idx = next.findIndex(g => g.id === group.id);
    if (idx > -1) next[idx] = groupToSave; else next.push(groupToSave);
    setCustomGroups(next);
    saveCustomGroups(next);
    setActiveTab(groupToSave.id);
    setHasPendingChanges(true);
  };

  const handleDeleteGroup = (groupId: string) => {
    const isDefault = defaultGroups.some(g => g.id === groupId);
    let nextGroups = [...customGroups];

    if (isDefault) {
       const existingMap = new Map<string, NavGroup>();
       defaultGroups.forEach(g => existingMap.set(g.id, g));
       customGroups.forEach(g => existingMap.set(g.id, g));
       const toMark = existingMap.get(groupId);
       if (toMark) {
         const marked = { ...toMark, isDeleted: true };
         const idx = nextGroups.findIndex(g => g.id === groupId);
         if (idx > -1) nextGroups[idx] = marked; else nextGroups.push(marked);
       }
    } else {
       nextGroups = nextGroups.filter(g => g.id !== groupId);
    }

    setCustomGroups(nextGroups);
    saveCustomGroups(nextGroups);
    if (activeTab === groupId && mergedGroups.length > 1) {
      const remaining = mergedGroups.filter(g => g.id !== groupId);
      setActiveTab(remaining[0]?.id || "");
    }
    setHasPendingChanges(true);
  };

  // ——— Auth ———
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    setIsAuthenticating(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: authPassword })
      });
      if (res.ok) {
        const data = await res.json();
        setJwtToken(data.token);
        setIsAdmin(true);
        localStorage.setItem("nav_token", data.token);
        setShowAuthModal(false);
        setAuthPassword("");
      } else { setAuthError("密码错误或暂未配置"); }
    } catch { setAuthError("请求出错"); }
    finally { setIsAuthenticating(false); }
  };

  const handleLogout = () => {
    setIsAdmin(false);
    setJwtToken("");
    localStorage.removeItem("nav_token");
  };

  // ——— Derived data ———
  const allItemsMap = new Map<string, NavItem>();
  items.forEach(item => allItemsMap.set(item.id, item));
  customItems.forEach(item => allItemsMap.set(item.id, item));
  const allItems = Array.from(allItemsMap.values()).filter(i => !i.isDeleted);

  const currentTabGroup = mergedGroups.find(g => g.id === activeTab);
  const currentTabItems = currentTabGroup ? allItems.filter(item => item.group === activeTab) : [];
  const sortedCurrentTabItems = isMounted
    ? sortNavItems(currentTabItems, clickCounts, currentTabGroup?.sortMode)
    : [...currentTabItems].sort((a, b) => (a.defaultOrder ?? 999) - (b.defaultOrder ?? 999));

  const handleDragEndCards = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!currentTabGroup) return;

    const newArray = reorderNavItems(
      sortedCurrentTabItems,
      String(active.id),
      over ? String(over.id) : null,
    );
    if (!newArray) return;

    const newCustomItems = [...customItems];
    newArray.forEach((item) => {
      const existingIdx = newCustomItems.findIndex(i => i.id === item.id);
      if (existingIdx > -1) {
        newCustomItems[existingIdx] = item;
      } else {
        newCustomItems.push(item);
      }
    });

    const manualGroup: NavGroup = { ...currentTabGroup, sortMode: "manual" };
    const newCustomGroups = [...customGroups];
    const groupIndex = newCustomGroups.findIndex(group => group.id === manualGroup.id);
    if (groupIndex > -1) {
      newCustomGroups[groupIndex] = manualGroup;
    } else {
      newCustomGroups.push(manualGroup);
    }

    setCustomItems(newCustomItems);
    localStorage.setItem("nav_custom_items", JSON.stringify(newCustomItems));
    setCustomGroups(newCustomGroups);
    saveCustomGroups(newCustomGroups);
    setHasPendingChanges(true);
  };

  return (
    <div className="w-full flex flex-col mt-4 pb-10 relative z-10">
      {/* Top Action Bar */}
      <div className="flex justify-end gap-2 flex-shrink-0 px-1 pb-4 mb-4 items-center flex-wrap" style={{ borderBottom: '1px solid var(--border-color)' }}>
        {/* Antigravity Quota Link */}
        <Link
          href="/quota"
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-full shadow-sm hover:shadow-md transition-all duration-200"
          style={{ color: 'var(--text-secondary)', background: 'var(--bg-tab)', border: '1px solid var(--border-color)' }}
          title="查看 Antigravity 额度"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
          </svg>
          额度
        </Link>

        {/* Theme Toggle */}
        <button
          onClick={toggleTheme}
          className="p-2.5 rounded-full shadow-sm transition-all duration-300 hover:scale-110 relative overflow-hidden w-10 h-10 flex items-center justify-center"
          style={{ color: 'var(--text-secondary)', background: 'var(--bg-tab)', border: '1px solid var(--border-color)' }}
          title={theme === "light" ? "切换深色模式" : "切换浅色模式"}
        >
          {/* Exit Icon */}
          {prevTheme === "light" && (
            <div className="theme-icon-exit">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" /></svg>
            </div>
          )}
          {prevTheme === "dark" && (
            <div className="theme-icon-exit">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" /></svg>
            </div>
          )}

          {/* Enter Icon */}
          <div key={theme} className="theme-icon-enter">
            {theme === "light" ? (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" /></svg>
            ) : (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" /></svg>
            )}
          </div>
        </button>

        {isAdmin ? (
          <>
            <button
              onClick={handleManualSync}
              disabled={isSyncing}
              className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold rounded-full transition-all duration-300 ${
                hasPendingChanges
                  ? "text-white bg-amber-500 hover:bg-amber-600 shadow-md shadow-amber-500/30 hover:-translate-y-0.5"
                  : "hover:shadow-md"
              }`}
              style={!hasPendingChanges ? { color: 'var(--text-secondary)', background: 'var(--bg-tab)', border: '1px solid var(--border-color)' } : undefined}
              title="同步到云端"
            >
              {isSyncing ? (
                <svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
              ) : (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" /></svg>
              )}
              {hasPendingChanges ? "同步云端" : "已同步"}
            </button>
            {syncMessage && (
              <span className={`text-xs font-semibold px-2 py-1 rounded-full ${syncMessage.startsWith("✓") ? "text-green-600 bg-green-50" : "text-red-600 bg-red-50"}`}>
                {syncMessage}
              </span>
            )}
            <button
              onClick={openAddCardModal}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] hover:-translate-y-0.5 rounded-full transition-all duration-300"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" /></svg>
              添加链接
            </button>
            <button
              onClick={handleLogout}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold rounded-full transition-all duration-300"
              style={{ color: 'var(--text-secondary)', background: 'var(--bg-tab)', border: '1px solid var(--border-color)' }}
            >
              退出管理
            </button>
          </>
        ) : (
          <button
            onClick={() => setShowAuthModal(true)}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold shadow-sm hover:shadow-md rounded-full transition-all duration-300"
            style={{ color: 'var(--text-secondary)', background: 'var(--bg-tab)', border: '1px solid var(--border-color)' }}
            title="进入管理模式"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
            解锁
          </button>
        )}
      </div>

      {/* Left-Right Layout */}
      <div className="flex flex-col sm:flex-row gap-6">
        {/* ===== Left Sidebar ===== */}
        <aside className="sm:w-48 md:w-52 flex-shrink-0 sm:sticky sm:top-6 sm:self-start z-20">
          <nav className="flex sm:flex-col gap-2 overflow-x-auto sm:overflow-x-visible sm:overflow-y-auto sm:max-h-[calc(100vh-180px)] scrollbar-hide pb-2 sm:pb-0 sm:pr-2">
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEndGroups}>
              <SortableContext items={mergedGroups.map(g => g.id)} strategy={horizontalListSortingStrategy}>
                {mergedGroups.map((group) => (
                  <SortableTab
                    key={group.id}
                    group={group}
                    isAdmin={isAdmin}
                    isActive={activeTab === group.id}
                    onTabClick={setActiveTab}
                    onEditClick={openEditGroupModal}
                  />
                ))}
              </SortableContext>
            </DndContext>
            {isAdmin && (
              <button
                onClick={openAddGroupModal}
                className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-dashed text-sm font-semibold transition-all duration-300 hover:scale-[1.02] hover:text-indigo-500 flex-shrink-0"
                style={{ color: 'var(--text-tertiary)', borderColor: 'var(--border-color)', background: 'transparent' }}
                title="新增分组"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                </svg>
                <span className="hidden sm:inline">新增</span>
              </button>
            )}
          </nav>
        </aside>

        {/* ===== Right Content ===== */}
        <main className="flex-1 min-w-0 animate-fade-in-up relative z-10" key={activeTab}>
          {currentTabGroup && currentTabItems.length > 0 ? (
            <GroupSection title={currentTabGroup.title} description={currentTabGroup.description}>
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEndCards}>
                <SortableContext items={sortedCurrentTabItems.map(i => i.id)} strategy={rectSortingStrategy}>
                  {sortedCurrentTabItems.map(item => (
                    <SortableCard
                      key={item.id}
                      item={item}
                      isAdmin={isAdmin}
                      onClick={handleCardClick}
                      onEdit={isAdmin ? openEditCardModal : undefined}
                      onDelete={isAdmin ? handleDeleteCard : undefined}
                    />
                  ))}
                </SortableContext>
              </DndContext>
            </GroupSection>
          ) : (
            <div className="flex flex-col items-center justify-center py-24 px-4 text-center backdrop-blur-sm rounded-3xl border border-dashed" style={{ background: 'var(--bg-empty)', borderColor: 'var(--border-color)' }}>
              <div className="w-16 h-16 bg-gradient-to-br from-blue-100 to-blue-50 rounded-full flex items-center justify-center mb-4">
                <svg className="w-8 h-8 text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" /></svg>
              </div>
              <p style={{ color: 'var(--text-secondary)' }} className="font-medium">当前分组下暂无链接</p>
              {isAdmin && (
                <button onClick={openAddCardModal} className="mt-4 text-sm font-bold text-blue-600 hover:text-blue-700 underline decoration-blue-200 underline-offset-4">立即添加一个</button>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Modals */}
      <AddCardModal isOpen={isCardModalOpen} onClose={() => setIsCardModalOpen(false)} onAdd={handleAddCard} onUpdate={handleUpdateCard} groups={mergedGroups} initialData={editingItem} activeGroupId={activeTab} />
      <GroupModal isOpen={isGroupModalOpen} onClose={() => setIsGroupModalOpen(false)} onSave={handleSaveGroup} onDelete={editingGroup ? handleDeleteGroup : undefined} initialData={editingGroup} existingGroupIds={mergedGroups.map(g => g.id)} />

      {/* Auth Modal */}
      {showAuthModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-md p-4 animate-fade-in">
          <div className="backdrop-blur-xl rounded-3xl shadow-[var(--shadow-card-hover)] w-full max-w-sm overflow-hidden" style={{ background: 'var(--bg-modal)', border: '1px solid var(--border-card)' }}>
            <div className="px-6 py-5 flex justify-between items-center" style={{ borderBottom: '1px solid var(--border-color)' }}>
              <h2 className="text-lg font-bold flex items-center gap-2" style={{ color: 'var(--text-heading)' }}>
                <svg className="w-5 h-5 text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
                验证管理员身份
              </h2>
              <button onClick={() => setShowAuthModal(false)} className="rounded-full p-1.5 transition-colors" style={{ color: 'var(--text-tertiary)', background: 'var(--bg-tab)' }}>
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
            <form onSubmit={handleLogin} className="p-6">
              <div className="mb-6">
                <label className="block text-sm font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>云端管理密钥</label>
                <input
                  type="password"
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 outline-none transition-all shadow-sm"
                  style={{ background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)' }}
                  placeholder="请输入 ADMIN_PASSWORD"
                  autoFocus
                />
                {authError && <p className="text-sm font-medium text-red-500 mt-2 bg-red-50 py-1.5 px-3 rounded-lg flex items-center gap-1.5"><svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>{authError}</p>}
              </div>
              <button
                type="submit" disabled={isAuthenticating}
                className="w-full flex justify-center items-center py-3 px-4 rounded-xl shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] hover:-translate-y-0.5 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 transition-all disabled:opacity-50"
              >
                {isAuthenticating ? (
                  <svg className="animate-spin h-5 w-5 text-white" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" /></svg>
                ) : "验 证"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
