"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { NavItem } from "@/data/types";
import NavCard from "@/components/NavCard";

interface SortableCardProps {
  item: NavItem;
  isAdmin: boolean;
  onClick: (item: NavItem) => void;
  onEdit?: (item: NavItem) => void;
  onDelete?: (id: string) => void;
}

export default function SortableCard({ item, isAdmin, onClick, onEdit, onDelete }: SortableCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: item.id,
    disabled: !isAdmin,
  });

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
    zIndex: isDragging ? 50 : "auto",
    opacity: isDragging ? 0.6 : 1,
    boxShadow: isDragging ? "var(--shadow-card-hover)" : "none",
    scale: isDragging ? "1.05" : "1",
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...(isAdmin ? attributes : {})}
      {...(isAdmin ? listeners : {})}
      className={`h-full touch-manipulation ${isDragging ? "cursor-grabbing" : isAdmin ? "cursor-grab" : ""}`}
      title={isAdmin ? "长按可拖拽排序" : undefined}
    >
      <div className={isDragging ? "pointer-events-none" : ""}>
        <NavCard
          item={item}
          onClick={onClick}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      </div>
    </div>
  );
}
