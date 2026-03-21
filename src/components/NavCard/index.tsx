"use client";

import { useEffect, useState, useMemo } from "react";
import Image from "next/image";
import { NavItem } from "@/data/types";
import { FallbackIcon } from "./FallbackIcon";

interface NavCardProps {
  item: NavItem;
  onClick: (item: NavItem) => void;
  onEdit?: (item: NavItem) => void;
  onDelete?: (id: string) => void;
}

export default function NavCard({ item, onClick, onEdit, onDelete }: NavCardProps) {
  const [imgError, setImgError] = useState(false);

  const domain = useMemo(() => {
    try {
      return new URL(item.url).hostname.replace(/^www\./, "");
    } catch {
      return item.url;
    }
  }, [item.url]);

  const getProxiedUrl = (url: string) => {
    if (!url || url === "none" || url.startsWith("/")) return url;
    return `/api/proxy?url=${encodeURIComponent(url)}`;
  };

  return (
    <div className="relative group/card h-full transition-all duration-300 hover:-translate-y-1">
      <a
        href={item.url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => onClick(item)}
        className="relative flex items-center gap-4 p-4 h-full backdrop-blur-xl rounded-2xl rainbow-border-hover"
        style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-card)',
          boxShadow: 'var(--shadow-card)',
        }}
        onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.boxShadow = 'var(--shadow-card-hover)'; (e.currentTarget as HTMLElement).style.borderColor = 'transparent'; }}
        onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.boxShadow = 'var(--shadow-card)'; (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-card)'; }}
      >
        <div className="relative w-12 h-12 flex-shrink-0 flex items-center justify-center rounded-xl transition-all duration-300 z-10" style={{ background: `linear-gradient(to bottom right, var(--icon-bg-from), var(--icon-bg-to))` }}>
          <div className="relative z-10 flex items-center justify-center w-full h-full rounded-xl overflow-hidden">
            {item.logo && !imgError && item.logo !== "none" ? (
              <Image src={getProxiedUrl(item.logo)} alt={item.title} width={28} height={28} className="object-contain" onError={() => setImgError(true)} unoptimized referrerPolicy="no-referrer"
                crossOrigin="anonymous" />
            ) : item.icon?.type === "url" && !imgError ? (
              <Image src={getProxiedUrl(item.icon.value)} alt={item.title} width={28} height={28} className="object-contain" onError={() => setImgError(true)} unoptimized referrerPolicy="no-referrer"
                crossOrigin="anonymous" />
            ) : (
              <FallbackIcon title={item.title} brandColor={item.icon?.type === "bg" ? item.icon.value : undefined} />
            )}
          </div>
        </div>

        <div className="flex flex-col flex-1 min-w-0 z-10">
          <h3 className="text-base font-bold truncate transition-colors duration-200 drop-shadow-sm group-hover/card:text-blue-500" style={{ color: 'var(--text-primary)' }}>
            {item.title}
          </h3>
          <p className="text-xs truncate font-medium mt-0.5 group-hover/card:text-blue-400/70 transition-colors duration-200" style={{ color: 'var(--text-tertiary)' }}>
            {domain}
          </p>
        </div>
      </a>

      {/* Action Buttons (Admin Only) */}
      {(onEdit || onDelete) && (
        <div className="absolute top-2 right-2 flex flex-col gap-1.5 opacity-0 group-hover/card:opacity-100 transition-all duration-200 z-20">
          {onEdit && (
            <button
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); onEdit(item); }}
              className="p-2 backdrop-blur-md rounded-full shadow-sm hover:scale-110 transition-transform flex items-center justify-center"
              style={{ background: 'var(--bg-card)', color: 'var(--text-tertiary)', border: '1px solid var(--border-color)' }}
              title="修改卡片"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
              </svg>
            </button>
          )}
          {onDelete && (
            <button
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); onDelete(item.id); }}
              className="p-2 backdrop-blur-md rounded-full shadow-sm hover:scale-110 transition-transform hover:text-red-500 hover:border-red-200 flex items-center justify-center"
              style={{ background: 'var(--bg-card)', color: 'var(--text-tertiary)', border: '1px solid var(--border-color)' }}
              title="删除项"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
