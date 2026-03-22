"use client";

import { useState, useEffect } from "react";
import { NavGroup } from "@/data/types";

interface GroupModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (group: NavGroup) => void;
  onDelete?: (groupId: string) => void;
  initialData?: NavGroup | null;
  existingGroupIds: string[];
}

export default function GroupModal({ isOpen, onClose, onSave, onDelete, initialData, existingGroupIds }: GroupModalProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const isEditing = !!initialData;

  useEffect(() => {
    if (isOpen) {
      setTitle(initialData?.title || "");
      setDescription(initialData?.description || "");
      setShowDeleteConfirm(false);
    }
  }, [isOpen, initialData]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    const id = initialData?.id || `group_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    
    const group: NavGroup = {
      id,
      title: title.trim(),
      description: description.trim() || undefined,
      defaultOrder: initialData?.defaultOrder ?? (existingGroupIds.length + 1),
    };

    onSave(group);
    onClose();
  };

  const handleDelete = () => {
    if (initialData && onDelete) {
      onDelete(initialData.id);
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4 animate-fade-in">
      <div className="backdrop-blur-xl rounded-3xl shadow-[var(--shadow-card-hover)] border w-full max-w-md overflow-hidden" style={{ background: 'var(--bg-modal)', borderColor: 'var(--border-color)' }}>
        <div className="px-6 py-5 flex justify-between items-center border-b" style={{ borderColor: 'var(--border-color)' }}>
          <h2 className="text-lg font-bold flex items-center gap-2" style={{ color: 'var(--text-heading)' }}>
            <svg className="w-5 h-5 text-indigo-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
            </svg>
            {isEditing ? "编辑分组" : "新增分组"}
          </h2>
          <button
            onClick={onClose}
            className="rounded-full p-1.5 transition-colors hover:opacity-80"
            style={{ color: 'var(--text-secondary)', background: 'var(--bg-empty)' }}
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div>
            <label className="block text-sm font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>
              分组名称 <span className="text-red-400">*</span>
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-4 py-3 border focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 outline-none transition-all shadow-sm rounded-xl"
              style={{ background: 'var(--bg-input)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
              placeholder="例如：Tools、Learning"
              autoFocus
              required
            />
          </div>

          <div>
            <label className="block text-sm font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>
              分组描述 <span style={{ color: 'var(--text-tertiary)' }} className="font-normal">(可选)</span>
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-4 py-3 border focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 outline-none transition-all shadow-sm rounded-xl"
              style={{ background: 'var(--bg-input)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
              placeholder="简短描述这个分组的用途"
            />
          </div>

          <div className="flex gap-3 pt-2">
            {isEditing && onDelete && (
              <>
                {!showDeleteConfirm ? (
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(true)}
                    className="px-4 py-3 text-sm font-semibold text-red-500 hover:text-white hover:bg-red-500 border border-red-200 hover:border-red-500 rounded-xl transition-all"
                  >
                    删除
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="px-4 py-3 text-sm font-bold text-white bg-red-500 hover:bg-red-600 rounded-xl transition-all shadow-md animate-pulse"
                  >
                    确认删除？
                  </button>
                )}
              </>
            )}

            <button
              type="submit"
              disabled={!title.trim()}
              className="flex-1 py-3 px-4 rounded-xl shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] hover:-translate-y-0.5 text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 transition-all"
            >
              {isEditing ? "保 存" : "添 加"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
