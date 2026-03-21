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
}

export default function AddCardModal({
  isOpen,
  onClose,
  onAdd,
  onUpdate,
  groups,
  initialData,
}: AddCardModalProps) {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [logo, setLogo] = useState("");
  const [group, setGroup] = useState(groups[0]?.id || "");
  const [isLoading, setIsLoading] = useState(false);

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
        setGroup(groups[0]?.id || "");
      }
      setIsLoading(false);
    }
  }, [isOpen, initialData, groups]);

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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden max-h-[95vh] flex flex-col">
        <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center shrink-0">
          <h2 className="text-xl font-semibold text-gray-900">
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
              <label htmlFor="url" className="block text-sm font-medium text-gray-700 mb-1">
                链接 <span className="text-red-500">*</span>
              </label>
              <input
                type="url"
                id="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                required
                disabled={isLoading}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-shadow disabled:bg-gray-50 disabled:text-gray-500"
                placeholder="https://github.com"
              />
              <p className="text-xs text-gray-500 mt-1">输入链接即可，标题和图标会自动抓取</p>
            </div>

            <div>
              <label htmlFor="title" className="block text-sm font-medium text-gray-700 mb-1">
                标题 <span className="text-gray-400 font-normal">(可选)</span>
              </label>
              <input
                type="text"
                id="title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={isLoading}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-shadow disabled:bg-gray-50 disabled:text-gray-500"
                placeholder="自定义标题"
              />
            </div>

            <div>
              <label htmlFor="logo" className="block text-sm font-medium text-gray-700 mb-1">
                图标链接 <span className="text-gray-400 font-normal">(可选)</span>
              </label>
              <input
                type="url"
                id="logo"
                value={logo}
                onChange={(e) => setLogo(e.target.value)}
                disabled={isLoading}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-shadow disabled:bg-gray-50 disabled:text-gray-500"
                placeholder="强制使用此图片作为图标"
              />
            </div>

            <div>
              <label htmlFor="group" className="block text-sm font-medium text-gray-700 mb-1">
                所属分组 <span className="text-red-500">*</span>
              </label>
              <select
                id="group"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
                required
                disabled={isLoading}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-shadow bg-white disabled:bg-gray-50 disabled:text-gray-500"
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}
                  </option>
                ))}
              </select>
            </div>
          </form>
        </div>

        <div className="px-6 py-4 bg-gray-50 border-t border-gray-100 flex justify-end space-x-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 hover:bg-gray-50 rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-gray-200 disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="submit"
            form="card-form"
            disabled={isLoading}
            className="inline-flex items-center justify-center px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 disabled:opacity-70 min-w-[80px]"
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
