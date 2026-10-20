# Texts reveal

## When to use

Staggered blurred rise of stacked text lines. Each line fades in with a small blur and vertical travel, offset by a per-item stagger delay. Great for hero sections and intro animations.

## HTML usage

```html
<div class="t-texts-reveal">
  <p class="t-text-line">First line</p>
  <p class="t-text-line">Second line</p>
  <p class="t-text-line">Third line</p>
</div>
```

## CSS

```css
.t-text-line {
  transition:
    opacity 400ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 400ms cubic-bezier(0.22, 1, 0.36, 1),
    filter 400ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform, opacity, filter;
}
.t-texts-reveal:not(.is-visible) .t-text-line {
  opacity: 0;
  transform: translateY(12px);
  filter: blur(3px);
}
.t-texts-reveal.is-visible .t-text-line:nth-child(1) { transition-delay: 0ms; }
.t-texts-reveal.is-visible .t-text-line:nth-child(2) { transition-delay: 80ms; }
.t-texts-reveal.is-visible .t-text-line:nth-child(3) { transition-delay: 160ms; }
```
