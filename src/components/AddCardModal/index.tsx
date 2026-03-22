"use client";

import { useEffect, useState } from "react";
import { NavGroup, NavItem } from "@/data/types";

interface AddCardModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAdd: (item: Omit<NavItem, "id">) => void;
  onUpdate: (item: NavItem) => void;
  groups: NavGroup[];
  initialData?: NavItem | null;
  activeGroupId?: string;
}

export default function AddCardModal({
  isOpen,
  onClose,
  onAdd,
  onUpdate,
  groups,
  initialData,
  activeGroupId,
}: AddCardModalProps) {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [logo, setLogo] = useState("");
  const [group, setGroup] = useState(groups[0]?.id || "");
  const [isLoading, setIsLoading] = useState(false);
  const [isFetchingMeta, setIsFetchingMeta] = useState(false);
  const [fetchedMeta, setFetchedMeta] = useState<{title: string, icon: string} | null>(null);

  useEffect(() => {
    if (isOpen) {
      if (initialData) {
        setTitle(initialData.title);
        setUrl(initialData.url);
        setLogo(initialData.logo || "");
        setGroup(initialData.group);
      } else {
        setTitle("");
        setUrl("");
        setLogo("");
        setGroup(activeGroupId || groups[0]?.id || "");
      }
      setIsLoading(false);
      setIsFetchingMeta(false);
      setFetchedMeta(null);
    }
  }, [isOpen, initialData, groups, activeGroupId]);

  const handleManualFetch = async () => {
    const finalUrl = url.trim();
    if (!finalUrl) {
      alert("请先填入链接");
      return;
    }
    setIsFetchingMeta(true);
    setFetchedMeta(null);
    try {
      const res = await fetch(`/api/meta?url=${encodeURIComponent(finalUrl)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.title || data.icon) {
          setFetchedMeta({ title: data.title || "", icon: data.icon || "" });
        }
      }
    } catch (err) {
      console.warn("Manual fetch metadata failed:", err);
    } finally {
      setIsFetchingMeta(false);
    }
  };

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalUrl = url.trim();
    if (!finalUrl || !group) return;

    setIsLoading(true);

    let finalTitle = title.trim();
    let finalLogo = logo.trim();

    // Auto fetch if title or logo is missing
    if (!finalTitle || !finalLogo) {
      try {
        const res = await fetch(`/api/meta?url=${encodeURIComponent(finalUrl)}`);
        if (res.ok) {
          const data = await res.json();
          if (!finalTitle && data.title) {
            finalTitle = data.title;
          }
          if (!finalLogo && data.icon) {
            finalLogo = data.icon;
          }
        }
      } catch (err) {
        console.warn("Auto fetch metadata failed:", err);
      }
    }

    // Fallback if still no title
    if (!finalTitle) {
      try {
        const parsedUrl = new URL(/^https?:\/\//i.test(finalUrl) ? finalUrl : `https://${finalUrl}`);
        finalTitle = parsedUrl.hostname;
      } catch (e) {
        finalTitle = finalUrl;
      }
    }

    if (initialData) {
      onUpdate({
        ...initialData,
        title: finalTitle,
        url: finalUrl,
        logo: finalLogo,
        group: group,
      });
    } else {
      onAdd({
        title: finalTitle,
        url: finalUrl,
        logo: finalLogo,
        group: group,
        defaultOrder: 999,
      });
    }

    setIsLoading(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
      <div className="rounded-2xl shadow-[var(--shadow-card-hover)] w-full max-w-md overflow-hidden max-h-[95vh] flex flex-col border" style={{ background: 'var(--bg-modal)', borderColor: 'var(--border-color)' }}>
        <div className="px-6 py-4 border-b flex justify-between items-center shrink-0" style={{ borderColor: 'var(--border-color)' }}>
          <h2 className="text-xl font-semibold" style={{ color: 'var(--text-heading)' }}>
            {initialData ? "修改链接" : "手动添加链接"}
          </h2>
          <button
            onClick={onClose}
            disabled={isLoading}
            className="text-gray-400 hover:text-gray-600 focus:outline-none p-1 disabled:opacity-50"
            title="关闭"
          >
            <svg
              className="w-5 h-5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="p-6 overflow-y-auto">
          <form id="card-form" onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="url" className="block text-sm font-medium mb-1" style={{ color: 'var(--text-primary)' }}>
                链接 <span className="text-red-500">*</span>
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  id="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  required
                  disabled={isLoading}
                  className="flex-1 px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-shadow disabled:opacity-50"
                  style={{ background: 'var(--bg-input)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
                  placeholder="https://github.com"
                />
                <button
                  type="button"
                  onClick={handleManualFetch}
                  disabled={isFetchingMeta || isLoading}
                  className="flex-shrink-0 px-3 py-2 bg-blue-50 text-blue-600 rounded-lg text-sm font-medium hover:bg-blue-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed border border-blue-200"
                  title="自动探测网站的标题和图标"
                >
                  {isFetchingMeta ? "获取中..." : "👉 探测"}
                </button>
              </div>
              <p className="text-xs mt-1" style={{ color: 'var(--text-tertiary)' }}>输入链接后点击探测，或直接保存自动抓取</p>
            </div>

            <div className="relative">
              <label htmlFor="title" className="block text-sm font-medium mb-1" style={{ color: 'var(--text-primary)' }}>
                标题 <span className="font-normal" style={{ color: 'var(--text-tertiary)' }}>(可选)</span>
              </label>
              
              {fetchedMeta && (fetchedMeta.title || fetchedMeta.icon) && (
                <div className="absolute -top-1 right-0 z-10 animate-fade-in-up flex gap-1.5">
                  {fetchedMeta.title && (
                    <button 
                      type="button"
                      onClick={() => {
                          setTitle(fetchedMeta.title);
                          setFetchedMeta(prev => prev ? { ...prev, title: "" } : null);
                      }}
                      className="flex items-center gap-1 px-2.5 py-1.5 bg-blue-50 border border-blue-200 text-blue-700 rounded-lg hover:bg-blue-100 transition-colors shadow-sm"
                      title="点击仅应用标题"
                    >
                      <span className="text-xs font-semibold max-w-[80px] truncate">{fetchedMeta.title}</span>
                      <span className="text-blue-500 ml-0.5 text-[10px] font-bold shrink-0">应用标题</span>
                    </button>
                  )}
                  {fetchedMeta.icon && (
                    <button 
                      type="button"
                      onClick={() => {
                          setLogo(fetchedMeta.icon);
                          setFetchedMeta(prev => prev ? { ...prev, icon: "" } : null);
                      }}
                      className="flex items-center gap-1 px-2.5 py-1.5 bg-indigo-50 border border-indigo-200 text-indigo-700 rounded-lg hover:bg-indigo-100 transition-colors shadow-sm"
                      title="点击仅应用图标"
                    >
                      <img src={`/api/proxy?url=${encodeURIComponent(fetchedMeta.icon)}`} className="w-4 h-4 rounded-sm object-contain bg-white/50" alt="" referrerPolicy="no-referrer" />
                      <span className="text-indigo-500 ml-0.5 text-[10px] font-bold shrink-0">应用图标</span>
                    </button>
                  )}
                </div>
              )}

              <input
                type="text"
                id="title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={isLoading}
                className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-shadow disabled:opacity-50"
                style={{ background: 'var(--bg-input)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
                placeholder="自定义标题"
              />
            </div>

            <div>
              <label htmlFor="logo" className="block text-sm font-medium mb-1" style={{ color: 'var(--text-primary)' }}>
                图标链接 <span className="font-normal" style={{ color: 'var(--text-tertiary)' }}>(可选)</span>
              </label>
              <input
                type="url"
                id="logo"
                value={logo}
                onChange={(e) => setLogo(e.target.value)}
                disabled={isLoading}
                className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-shadow disabled:opacity-50"
                style={{ background: 'var(--bg-input)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
                placeholder="强制使用此图片作为图标"
              />
            </div>

            <div>
              <label htmlFor="group" className="block text-sm font-medium mb-1" style={{ color: 'var(--text-primary)' }}>
                所属分组 <span className="text-red-500">*</span>
              </label>
              <select
                id="group"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
                required
                disabled={isLoading}
                className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-shadow disabled:opacity-50"
                style={{ background: 'var(--bg-input)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id} style={{ color: 'var(--text-primary)', background: 'var(--bg-modal)' }}>
                    {g.title}
                  </option>
                ))}
              </select>
            </div>
          </form>
        </div>

        <div className="px-6 py-4 border-t flex justify-end space-x-3 shrink-0" style={{ background: 'var(--bg-empty)', borderColor: 'var(--border-color)' }}>
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="px-4 py-2 text-sm font-medium border rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-gray-200 disabled:opacity-50 hover:opacity-80"
            style={{ background: 'var(--bg-input)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
          >
            取消
          </button>
          <button
            type="submit"
            form="card-form"
            disabled={isLoading}
            className="inline-flex items-center justify-center px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-[var(--shadow-card)] transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 disabled:opacity-70 min-w-[80px]"
          >
            {isLoading ? (
              <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
            ) : (
              "保存"
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
