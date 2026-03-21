"use client";

interface FallbackIconProps {
  title: string;
  brandColor?: string;
}

export function FallbackIcon({ title, brandColor }: FallbackIconProps) {
  const initial = title ? title.charAt(0).toUpperCase() : "?";
  
  return (
    <div 
      className="w-full h-full flex items-center justify-center text-white font-bold text-lg bg-blue-500 shadow-inner"
      style={brandColor ? { backgroundColor: brandColor } : undefined}
    >
      {initial}
    </div>
  );
}
