"use client";

import { useEffect, useRef, useState } from "react";

/**
 * AmbientBackground component
 * - Dark Mode: Starfield & Meteors (Canvas + CSS)
 * - Light Mode: Floating Aura / Gradient Mesh (Pure CSS with high blur)
 */
export default function AmbientBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [meteors, setMeteors] = useState<{ id: number; top: string; left: string; delay: string; duration: string }[]>([]);

  // 1. Dark Mode: Meteors logic
  useEffect(() => {
    const generateMeteors = () => {
      const count = 10;
      const newMeteors = Array.from({ length: count }).map((_, i) => ({
        id: i,
        top: `${Math.random() * 50}%`,
        left: `${Math.random() * 80 + 20}%`,
        delay: `${Math.random() * 15}s`,
        duration: `${Math.random() * 4 + 2}s`,
      }));
      setMeteors(newMeteors);
    };
    generateMeteors();
    const interval = setInterval(generateMeteors, 30000);
    return () => clearInterval(interval);
  }, []);

  // 2. Dark Mode: Starfield Engine (Canvas)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animationFrameId: number;
    let stars: { x: number; y: number; size: number; opacity: number; speed: number }[] = [];

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      initStars();
    };

    const initStars = () => {
      stars = [];
      const count = Math.floor((canvas.width * canvas.height) / 5000);
      for (let i = 0; i < count; i++) {
        stars.push({
          x: Math.random() * canvas.width,
          y: Math.random() * canvas.height,
          size: Math.random() * 1.5 + 0.5,
          opacity: Math.random(),
          speed: Math.random() * 0.01 + 0.005,
        });
      }
    };

    const draw = () => {
      const isDark = document.documentElement.getAttribute("data-theme") === "dark";
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      
      if (isDark) {
        ctx.fillStyle = "white";
        stars.forEach((star) => {
          ctx.globalAlpha = star.opacity * 0.7;
          ctx.beginPath();
          ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
          ctx.fill();

          star.opacity += star.speed;
          if (star.opacity > 1 || star.opacity < 0.2) {
            star.speed = -star.speed;
          }
        });
      }
      animationFrameId = requestAnimationFrame(draw);
    };

    window.addEventListener("resize", resize);
    resize();
    draw();

    return () => {
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(animationFrameId);
    };
  }, []);

  return (
    <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden bg-transparent">
      {/* --- Light Mode: Floating Aura / Gradient Mesh --- */}
      <div className="absolute inset-0 light-only opacity-0 transition-opacity duration-1000">
        {/* Animated Blobs */}
        <div className="aura-blob aura-1" />
        <div className="aura-blob aura-2" />
        <div className="aura-blob aura-3" />
        <div className="aura-blob aura-4" />
        
        {/* Extreme Blur Overlay */}
        <div className="absolute inset-0 backdrop-blur-[100px] pointer-events-none" />
        
        {/* Subtle noise/texture for premium feel */}
        <div className="absolute inset-0 opacity-[0.03] pointer-events-none bg-[url('https://grainy-gradients.vercel.app/noise.svg')]" />
      </div>

      {/* --- Dark Mode: Starfield Canvas --- */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full dark-only transition-opacity duration-1000"
      />

      {/* --- Dark Mode: Meteors --- */}
      <div className="absolute inset-0 dark-only">
        {meteors.map((m) => (
          <div
            key={m.id}
            className="meteor"
            style={{
              top: m.top,
              left: m.left,
              animationDelay: m.delay,
              animationDuration: m.duration,
              animationIterationCount: "infinite",
              animationName: "meteor",
              animationTimingFunction: "linear",
            }}
          />
        ))}
      </div>

      <style jsx>{`
        .light-only {
          opacity: 0;
          transition: opacity 1s ease;
        }
        :global(html[data-theme="light"]) .light-only {
          opacity: 1;
        }
        :global(html[data-theme="dark"]) .dark-only {
          opacity: 1;
        }
        :global(html[data-theme="light"]) .dark-only {
          opacity: 0;
        }

        /* Aura Blobs Styling - Enhanced for visibility */
        .aura-blob {
          position: absolute;
          border-radius: 50%;
          filter: blur(60px); /* Reduced from 80px */
          opacity: 0.65;      /* Increased from 0.45 */
          mix-blend-mode: soft-light;
          animation: float 25s infinite alternate ease-in-out;
        }

        .aura-1 {
          width: 55vw;
          height: 55vw;
          top: -15%;
          left: -10%;
          background: radial-gradient(circle, #93c5fd 0%, transparent 80%);
          animation-duration: 35s;
        }
        .aura-2 {
          width: 50vw;
          height: 50vw;
          bottom: -10%;
          right: -5%;
          background: radial-gradient(circle, #c084fc 0%, transparent 80%);
          animation-duration: 40s;
          animation-delay: -5s;
        }
        .aura-3 {
          width: 45vw;
          height: 45vw;
          top: 25%;
          right: 5%;
          background: radial-gradient(circle, #5eead4 0%, transparent 80%);
          animation-duration: 30s;
          animation-delay: -10s;
        }
        .aura-4 {
          width: 40vw;
          height: 40vw;
          bottom: 15%;
          left: 5%;
          background: radial-gradient(circle, #f472b6 0%, transparent 80%);
          animation-duration: 45s;
          animation-delay: -15s;
        }

        @keyframes float {
          0% { transform: translate(0, 0) scale(1); }
          33% { transform: translate(5vw, 10vh) scale(1.1); }
          66% { transform: translate(-5vw, 5vh) scale(0.9); }
          100% { transform: translate(2vw, -5vh) scale(1.05); }
        }
      `}</style>
    </div>
  );
}
