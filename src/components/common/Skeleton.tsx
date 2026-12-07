import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';

interface SkeletonProps {
  className?: string;
  variant?: 'rect' | 'circle' | 'text';
  theme?: 'light' | 'dark';
}

export const Skeleton: React.FC<SkeletonProps> = ({
  className = '',
  variant = 'rect',
  theme = 'light'
}) => {
  const shimmerClass = theme === 'dark' ? 'skeleton-shimmer-dark' : 'skeleton-shimmer';
  const shapeClass = variant === 'circle' ? 'rounded-full' : variant === 'text' ? 'rounded h-4' : 'rounded-md';

  return (
    <div className={`bg-gray-200 dark:bg-zinc-800 ${shimmerClass} ${shapeClass} ${className}`} />
  );
};

export const ProductCardSkeleton: React.FC<{ theme?: 'light' | 'dark' }> = ({ theme = 'light' }) => {
  const isDark = theme === 'dark';
  return (
    <div className={`p-3.5 rounded-xl border ${isDark ? 'border-zinc-800 bg-zinc-900' : 'border-gray-200/80 bg-white'} flex flex-col gap-3 h-full`}>
      <Skeleton className="w-full aspect-square rounded-lg" theme={theme} />
      <Skeleton className="w-3/4 h-4" variant="text" theme={theme} />
      <Skeleton className="w-1/2 h-3.5" variant="text" theme={theme} />
      <div className="flex items-center gap-2 mt-auto pt-2">
        <Skeleton className="w-1/3 h-5" variant="text" theme={theme} />
        <Skeleton className="w-1/4 h-4" variant="text" theme={theme} />
      </div>
    </div>
  );
};

export const HeroSkeleton: React.FC<{ heightClass?: string; theme?: 'light' | 'dark' }> = ({
  heightClass = 'h-[190px] md:h-[300px]',
  theme = 'light',
}) => (
  <div className="w-full">
    <Skeleton className={`w-full ${heightClass} rounded-2xl`} theme={theme} />
  </div>
);

export const CategoryStripSkeleton: React.FC<{ count?: number; theme?: 'light' | 'dark' }> = ({
  count = 6,
  theme = 'light',
}) => (
  <div className="flex items-center gap-3 overflow-hidden py-1">
    {Array.from({ length: count }).map((_, idx) => (
      <div key={idx} className="flex flex-col items-center gap-2 shrink-0 w-20">
        <Skeleton className="w-14 h-14" variant="circle" theme={theme} />
        <Skeleton className="w-14 h-3" variant="text" theme={theme} />
      </div>
    ))}
  </div>
);

export const ProductGridSkeleton: React.FC<{
  count?: number;
  colsClass?: string;
  theme?: 'light' | 'dark';
}> = ({
  count = 8,
  colsClass = 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 md:gap-4',
  theme = 'light',
}) => (
  <div className={`grid ${colsClass}`}>
    {Array.from({ length: count }).map((_, idx) => (
      <ProductCardSkeleton key={idx} theme={theme} />
    ))}
  </div>
);

export const DetailSkeleton: React.FC<{ theme?: 'light' | 'dark' }> = ({ theme = 'light' }) => (
  <div className="max-w-6xl mx-auto px-4 py-6 grid grid-cols-1 md:grid-cols-2 gap-6">
    <Skeleton className="w-full aspect-square rounded-2xl" theme={theme} />
    <div className="flex flex-col gap-4">
      <Skeleton className="w-1/3 h-4" variant="text" theme={theme} />
      <Skeleton className="w-5/6 h-7" variant="text" theme={theme} />
      <Skeleton className="w-1/2 h-6" variant="text" theme={theme} />
      <Skeleton className="w-full h-28 rounded-xl" theme={theme} />
      <div className="flex gap-3 mt-2">
        <Skeleton className="flex-1 h-12 rounded-xl" theme={theme} />
        <Skeleton className="flex-1 h-12 rounded-xl" theme={theme} />
      </div>
    </div>
  </div>
);

export const ScrollReveal: React.FC<{
  children: React.ReactNode;
  className?: string;
  delay?: number;
  direction?: 'up' | 'left' | 'right';
}> = ({ children, className = '', delay = 0, direction = 'up' }) => {
  const initial =
    direction === 'left'
      ? { opacity: 0, x: -72, scale: 0.96 }
      : direction === 'right'
      ? { opacity: 0, x: 72, scale: 0.96 }
      : { opacity: 0, y: 44, scale: 0.97 };

  return (
    <motion.div
      initial={initial}
      whileInView={{ opacity: 1, x: 0, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

export const ScrollRevealCard: React.FC<{
  children: React.ReactNode;
  index?: number;
  cols?: number;
  direction?: 'left' | 'right' | 'up';
  className?: string;
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
}> = ({ children, index = 0, cols = 2, direction, className = '', onClick }) => {
  let resolvedDir: 'left' | 'right' | 'up' = direction || 'left';
  if (!direction) {
    if (cols === 1) {
      resolvedDir = index % 2 === 0 ? 'left' : 'right';
    } else if (cols === 3) {
      const col = index % 3;
      resolvedDir = col === 0 ? 'left' : col === 2 ? 'right' : (Math.floor(index / 3) % 2 === 0 ? 'left' : 'right');
    } else {
      const col = index % cols;
      resolvedDir = col < cols / 2 ? 'left' : 'right';
    }
  }

  const initial =
    resolvedDir === 'left'
      ? { opacity: 0, x: -72, scale: 0.94 }
      : resolvedDir === 'right'
      ? { opacity: 0, x: 72, scale: 0.94 }
      : { opacity: 0, y: 44, scale: 0.94 };

  const row = Math.floor(index / Math.max(1, cols));
  const colDelay = (index % Math.max(1, cols)) * 0.06;

  return (
    <motion.div
      initial={initial}
      whileInView={{ opacity: 1, x: 0, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{
        duration: 0.55,
        delay: Math.min(colDelay + (row % 2) * 0.04, 0.24),
        ease: [0.22, 1, 0.36, 1],
      }}
      onClick={onClick}
      className={className}
    >
      {children}
    </motion.div>
  );
};

export function useTransitionSkeleton(triggerKey: string, durationMs = 240): boolean {
  const [active, setActive] = useState(true);

  useEffect(() => {
    setActive(true);
    const t = setTimeout(() => setActive(false), durationMs);
    return () => clearTimeout(t);
  }, [triggerKey, durationMs]);

  return active;
}
