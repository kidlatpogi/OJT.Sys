'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * AnimatedNumber: smoothly counts up/down to `value` using ease-out cubic interpolation.
 */
export function AnimatedNumber({
  value,
  decimals = 2,
  prefix = '',
  suffix = '',
  durationMs = 420,
  className,
}: {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  durationMs?: number;
  className?: string;
}) {
  const target = Number.isFinite(value) ? value : 0;
  const [display, setDisplay] = useState(target);
  const prevRef = useRef(target);

  useEffect(() => {
    const startVal = prevRef.current;
    if (startVal === target) return;

    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = startVal + (target - startVal) * eased;
      setDisplay(current);

      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        prevRef.current = target;
        setDisplay(target);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
      prevRef.current = target;
    };
  }, [target, durationMs]);

  const factor = Math.pow(10, decimals);
  const formatted = Math.round(display * factor) / factor;

  return (
    <span className={className}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

/**
 * spawnCelebrationParticles: lightweight DOM particle burst for completed tasks.
 */
export function spawnCelebrationParticles(anchor: HTMLElement | null) {
  if (typeof document === 'undefined' || !anchor) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  const rect = anchor.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;

  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '0';
  container.style.top = '0';
  container.style.width = '100vw';
  container.style.height = '100vh';
  container.style.pointerEvents = 'none';
  container.style.zIndex = '9999';
  document.body.appendChild(container);

  const colors = ['#C44900', '#F59E0B', '#FB923C', '#10B981', '#FDBA74'];
  const count = 10;

  for (let i = 0; i < count; i++) {
    const dot = document.createElement('span');
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
    const distance = 18 + Math.random() * 20;
    const size = 4 + Math.random() * 3;
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance;

    dot.style.position = 'fixed';
    dot.style.left = `${cx}px`;
    dot.style.top = `${cy}px`;
    dot.style.width = `${size}px`;
    dot.style.height = `${size}px`;
    dot.style.borderRadius = '9999px';
    dot.style.backgroundColor = colors[i % colors.length];
    dot.style.transform = 'translate(-50%, -50%) scale(1)';
    dot.style.opacity = '1';
    dot.style.transition =
      'transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 420ms ease-out';

    container.appendChild(dot);

    requestAnimationFrame(() => {
      dot.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.2)`;
      dot.style.opacity = '0';
    });
  }

  window.setTimeout(() => {
    container.remove();
  }, 460);
}

/**
 * useElasticOverscroll: adds subtle rubber-band resistance at top/bottom scroll boundaries
 * and springs back smoothly on release.
 */
export function useElasticOverscroll(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    let startY = 0;
    let pulling = false;
    let currentOffset = 0;
    let wheelTimeout: number | null = null;

    const applyOffset = (offset: number, animate: boolean) => {
      currentOffset = offset;
      el.style.transition = animate
        ? 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)'
        : 'none';
      el.style.transform = offset === 0 ? '' : `translate3d(0, ${offset}px, 0)`;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      startY = e.touches[0].clientY;
      pulling = true;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!pulling || e.touches.length !== 1) return;
      const dy = e.touches[0].clientY - startY;
      const atTop = el.scrollTop <= 0;
      const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;

      if ((atTop && dy > 0) || (atBottom && dy < 0)) {
        const damped = Math.sign(dy) * Math.min(36, Math.pow(Math.abs(dy), 0.72));
        applyOffset(damped, false);
      } else if (currentOffset !== 0) {
        applyOffset(0, true);
      }
    };

    const onTouchEnd = () => {
      pulling = false;
      if (currentOffset !== 0) {
        applyOffset(0, true);
      }
    };

    const onWheel = (e: WheelEvent) => {
      const atTop = el.scrollTop <= 0 && e.deltaY < 0;
      const atBottom =
        el.scrollTop + el.clientHeight >= el.scrollHeight - 1 && e.deltaY > 0;
      if (!atTop && !atBottom) return;

      const impulse = Math.sign(-e.deltaY) * Math.min(20, Math.abs(e.deltaY) * 0.25);
      applyOffset(impulse, false);

      if (wheelTimeout) window.clearTimeout(wheelTimeout);
      wheelTimeout = window.setTimeout(() => {
        applyOffset(0, true);
      }, 90);
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: true });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: true });

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('wheel', onWheel);
      if (wheelTimeout) window.clearTimeout(wheelTimeout);
    };
  }, [ref]);
}

/**
 * useFlipList: animates rows smoothly into their new positions when order changes.
 */
export function useFlipList(orderKey: string) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const positionsRef = useRef<Map<string, number>>(new Map());

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const children = Array.from(container.children) as HTMLElement[];
    const nextPositions = new Map<string, number>();

    for (const child of children) {
      const key = child.dataset.flipKey;
      if (!key) continue;
      const top = child.getBoundingClientRect().top;
      nextPositions.set(key, top);

      const prevTop = positionsRef.current.get(key);
      if (prevTop !== undefined) {
        const deltaY = prevTop - top;
        if (Math.abs(deltaY) > 1) {
          child.style.transition = 'none';
          child.style.transform = `translate3d(0, ${deltaY}px, 0)`;
          requestAnimationFrame(() => {
            child.style.transition = 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)';
            child.style.transform = 'translate3d(0, 0, 0)';
          });
        }
      }
    }

    positionsRef.current = nextPositions;
  }, [orderKey]);

  return containerRef;
}

/**
 * useSlidingIndicator: measures the active `[data-tab-key]` child inside `containerRef`
 * and returns CSS positioning for a smooth sliding highlight pill.
 */
export function useSlidingIndicator(
  containerRef: React.RefObject<HTMLElement | null>,
  activeKey: string,
  axis: 'x' | 'y'
) {
  const [style, setStyle] = useState<{
    left?: number;
    top?: number;
    width?: number;
    height?: number;
    opacity: number;
  }>({ opacity: 0 });

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const update = () => {
      const target = container.querySelector<HTMLElement>(
        `[data-tab-key="${activeKey}"]`
      );
      if (!target) {
        setStyle((prev) => ({ ...prev, opacity: 0 }));
        return;
      }
      if (axis === 'x') {
        setStyle({
          left: target.offsetLeft,
          top: target.offsetTop,
          width: target.offsetWidth,
          height: target.offsetHeight,
          opacity: 1,
        });
      } else {
        setStyle({
          left: target.offsetLeft,
          top: target.offsetTop,
          width: target.offsetWidth,
          height: target.offsetHeight,
          opacity: 1,
        });
      }
    };

    update();
    window.addEventListener('resize', update);
    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    ro?.observe(container);
    return () => {
      window.removeEventListener('resize', update);
      ro?.disconnect();
    };
  }, [containerRef, activeKey, axis]);

  return style;
}
