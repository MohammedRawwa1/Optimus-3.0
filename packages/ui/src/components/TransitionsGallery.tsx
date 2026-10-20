/**
 * Transitions Gallery — Adapted from transitions.dev-main
 *
 * A collection of animated UI transitions and components for
 * page transitions, element animations, micro-interactions,
 * and smooth state changes.
 */

import React, { useState, useCallback, useRef, useEffect } from 'react';

// =============================================================================
// Transition Types
// =============================================================================

export type TransitionType =
  | 'fade'
  | 'slide-up'
  | 'slide-down'
  | 'slide-left'
  | 'slide-right'
  | 'scale'
  | 'rotate'
  | 'flip'
  | 'blur'
  | 'morph'
  | 'elastic'
  | 'bounce';

export interface TransitionConfig {
  type: TransitionType;
  duration: number;
  easing: string;
  delay?: number;
  stagger?: number;
}

// =============================================================================
// Transition Component
// =============================================================================

interface TransitionProps {
  children: React.ReactNode;
  show?: boolean;
  config?: Partial<TransitionConfig>;
  className?: string;
  onComplete?: () => void;
}

const DEFAULT_CONFIG: TransitionConfig = {
  type: 'fade',
  duration: 300,
  easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
};

function getTransitionStyles(config: TransitionConfig, entering: boolean): React.CSSProperties {
  const { type, duration, easing } = config;

  const base: React.CSSProperties = {
    transition: `all ${duration}ms ${easing}`,
    willChange: 'transform, opacity',
  };

  const from: React.CSSProperties = {};
  const to: React.CSSProperties = {};

  switch (type) {
    case 'fade':
      from.opacity = 0;
      to.opacity = 1;
      break;
    case 'slide-up':
      from.transform = 'translateY(20px)';
      from.opacity = 0;
      to.transform = 'translateY(0)';
      to.opacity = 1;
      break;
    case 'slide-down':
      from.transform = 'translateY(-20px)';
      from.opacity = 0;
      to.transform = 'translateY(0)';
      to.opacity = 1;
      break;
    case 'slide-left':
      from.transform = 'translateX(20px)';
      from.opacity = 0;
      to.transform = 'translateX(0)';
      to.opacity = 1;
      break;
    case 'slide-right':
      from.transform = 'translateX(-20px)';
      from.opacity = 0;
      to.transform = 'translateX(0)';
      to.opacity = 1;
      break;
    case 'scale':
      from.transform = 'scale(0.95)';
      from.opacity = 0;
      to.transform = 'scale(1)';
      to.opacity = 1;
      break;
    case 'rotate':
      from.transform = 'rotate(-10deg) scale(0.95)';
      from.opacity = 0;
      to.transform = 'rotate(0deg) scale(1)';
      to.opacity = 1;
      break;
    case 'flip':
      from.transform = 'perspective(600px) rotateX(-10deg)';
      from.opacity = 0;
      to.transform = 'perspective(600px) rotateX(0deg)';
      to.opacity = 1;
      break;
    case 'blur':
      from.filter = 'blur(8px)';
      from.opacity = 0;
      to.filter = 'blur(0px)';
      to.opacity = 1;
      break;
    case 'bounce':
      from.transform = 'translateY(30px)';
      from.opacity = 0;
      to.transform = 'translateY(0)';
      to.opacity = 1;
      break;
    case 'elastic':
      from.transform = 'scale(0.85)';
      from.opacity = 0;
      to.transform = 'scale(1)';
      to.opacity = 1;
      break;
    case 'morph':
      from.borderRadius = '50%';
      from.transform = 'scale(0.5)';
      from.opacity = 0;
      to.borderRadius = '0%';
      to.transform = 'scale(1)';
      to.opacity = 1;
      break;
  }

  return entering ? { ...base, ...to } : { ...base, ...from };
}

export const AnimatedTransition: React.FC<TransitionProps> = ({
  children,
  show = true,
  config: configOverride,
  className,
  onComplete,
}) => {
  const [mounted, setMounted] = useState(show);
  const config = { ...DEFAULT_CONFIG, ...configOverride };

  useEffect(() => {
    if (!show) {
      setMounted(false);
      return;
    }
    const timer = setTimeout(() => {
      setMounted(true);
      onComplete?.();
    }, config.delay || 0);
    return () => clearTimeout(timer);
  }, [show, config.delay, onComplete]);

  if (!show && !mounted) return null;

  return (
    <div
      className={className}
      style={getTransitionStyles(config, mounted)}
    >
      {children}
    </div>
  );
};

// =============================================================================
// Staggered List Transition
// =============================================================================

interface StaggerListProps {
  items: React.ReactNode[];
  transition?: Partial<TransitionConfig>;
  className?: string;
}

export const StaggerList: React.FC<StaggerListProps> = ({
  items,
  transition: configOverride,
  className,
}) => {
  const config = { ...DEFAULT_CONFIG, ...configOverride, stagger: configOverride?.stagger || 50 };

  return (
    <div className={className}>
      {items.map((item, index) => (
        <AnimatedTransition
          key={index}
          show={true}
          config={{
            ...config,
            delay: index * (config.stagger || 50),
          }}
        >
          {item}
        </AnimatedTransition>
      ))}
    </div>
  );
};

// =============================================================================
// Page Transition Wrapper
// =============================================================================

interface PageTransitionProps {
  children: React.ReactNode;
  locationKey?: string;
  type?: TransitionType;
  duration?: number;
}

export const PageTransition: React.FC<PageTransitionProps> = ({
  children,
  locationKey,
  type = 'slide-up',
  duration = 400,
}) => {
  return (
    <AnimatedTransition
      key={locationKey}
      show={true}
      config={{ type, duration }}
    >
      {children}
    </AnimatedTransition>
  );
};

// =============================================================================
// Micro-interaction Components
// =============================================================================

interface MicroInteractionProps {
  children: React.ReactNode;
  hover?: TransitionType;
  tap?: TransitionType;
  className?: string;
}

export const HoverScale: React.FC<{ children: React.ReactNode; scale?: number; className?: string }> = ({
  children,
  scale = 1.05,
  className,
}) => {
  const [isHovered, setIsHovered] = useState(false);

  return (
    <div
      className={className}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
        transform: isHovered ? `scale(${scale})` : 'scale(1)',
        transition: 'transform 200ms cubic-bezier(0.4, 0, 0.2, 1)',
        cursor: 'pointer',
      }}
    >
      {children}
    </div>
  );
};

// =============================================================================
// Animated Counter
// =============================================================================

interface AnimatedCounterProps {
  target: number;
  duration?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}

export const AnimatedCounter: React.FC<AnimatedCounterProps> = ({
  target,
  duration = 1000,
  prefix = '',
  suffix = '',
  className,
}) => {
  const [count, setCount] = useState(0);
  const frameRef = useRef<number>(0);

  useEffect(() => {
    const start = performance.now();
    const animate = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
      setCount(Math.floor(eased * target));

      if (progress < 1) {
        frameRef.current = requestAnimationFrame(animate);
      }
    };

    frameRef.current = requestAnimationFrame(animate);
    return () => { if (frameRef.current) cancelAnimationFrame(frameRef.current); };
  }, [target, duration]);

  return (
    <span className={className}>
      {prefix}{count.toLocaleString()}{suffix}
    </span>
  );
};

// =============================================================================
// Transition Gallery (for showcasing all transitions)
// =============================================================================

export const TransitionsGallery: React.FC = () => {
  const [activeType, setActiveType] = useState<TransitionType>('fade');
  const [triggerCount, setTriggerCount] = useState(0);

  const types: TransitionType[] = [
    'fade', 'slide-up', 'slide-down', 'slide-left', 'slide-right',
    'scale', 'rotate', 'flip', 'blur', 'bounce', 'elastic', 'morph',
  ];

  const trigger = useCallback(() => {
    setTriggerCount(prev => prev + 1);
  }, []);

  return (
    <div style={{ padding: '2rem', fontFamily: 'system-ui, sans-serif' }}>
      <h2 style={{ marginBottom: '1.5rem', fontSize: '1.5rem', fontWeight: 600 }}>
        UI Transitions Gallery
      </h2>

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '2rem' }}>
        {types.map(type => (
          <button
            key={type}
            onClick={() => { setActiveType(type); trigger(); }}
            style={{
              padding: '0.5rem 1rem',
              borderRadius: '6px',
              border: `2px solid ${activeType === type ? '#3b82f6' : '#e5e7eb'}`,
              background: activeType === type ? '#eff6ff' : 'white',
              cursor: 'pointer',
              fontSize: '0.875rem',
              fontWeight: activeType === type ? 600 : 400,
              transition: 'all 200ms',
            }}
          >
            {type}
          </button>
        ))}
      </div>

      <div style={{
        display: 'flex',
        gap: '2rem',
        alignItems: 'center',
        minHeight: '120px',
      }}>
        <AnimatedTransition
          key={`${activeType}-${triggerCount}`}
          show={true}
          config={{ type: activeType, duration: 500 }}
        >
          <div style={{
            width: '200px',
            height: '120px',
            background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
            borderRadius: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'white',
            fontWeight: 600,
            fontSize: '1.125rem',
            boxShadow: '0 10px 25px rgba(102, 126, 234, 0.4)',
          }}>
            {activeType}
          </div>
        </AnimatedTransition>

        <div style={{ color: '#6b7280', fontSize: '0.875rem', lineHeight: 1.6 }}>
          <p>Click a transition type to preview</p>
          <p>Each transition is smooth and performant</p>
        </div>
      </div>
    </div>
  );
};
