"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { NavGroup } from "@/data/types";
import { ReactNode } from "react";

interface SortableTabProps {
  group: NavGroup;
  isActive: boolean;
  isAdmin: boolean;
  onTabClick: (id: string) => void;
  onEditClick?: (group: NavGroup) => void;
}

export default function SortableTab({ group, isActive, isAdmin, onTabClick, onEditClick }: SortableTabProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: group.id,
    disabled: !isAdmin, // disable dragging if not admin
  });

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
    zIndex: isDragging ? 50 : "auto",
    opacity: isDragging ? 0.8 : 1,
    boxShadow: isDragging ? "0 10px 25px -5px rgba(0, 0, 0, 0.2)" : "none",
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...(isAdmin ? attributes : {})}
      {...(isAdmin ? listeners : {})}
      className="flex items-center gap-1.5 flex-shrink-0 relative"
      title={isAdmin ? "长按可拖拽排序" : undefined}
    >
      <button
        onClick={() => onTabClick(group.id)}
        className={`w-full text-left px-4 py-2.5 rounded-xl text-sm font-semibold transition-all duration-300 ${
          isActive
            ? "text-white bg-gradient-to-r from-blue-500 to-indigo-500 shadow-md shadow-blue-500/20"
            : "hover:scale-[1.02]"
        } ${isDragging ? "cursor-grabbing" : isAdmin ? "cursor-grab" : "cursor-pointer"}`}
        style={!isActive ? { color: 'var(--text-secondary)', background: 'var(--bg-tab)' } : undefined}
      >
        {group.title}
      </button>
      {isAdmin && isActive && onEditClick && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onEditClick(group);
          }}
          className="p-1.5 rounded-lg transition-all duration-200 hover:scale-110 hover:text-indigo-500 flex-shrink-0 cursor-pointer"
          style={{ color: 'var(--text-tertiary)' }}
          title="编辑分组"
        >
          <svg className="w-3.5 h-3.5 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
          </svg>
        </button>
      )}
    </div>
  );
}
