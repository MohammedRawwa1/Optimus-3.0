# Card hover tilt

## When to use

A 3D tilt toward the pointer on hover — the card rotates slightly on both X and Y axes following the mouse position. Adds depth and polish to card grids and galleries.

## HTML usage

```html
<div class="t-card-tilt">
  <div class="t-card-inner">…</div>
</div>
```

## CSS

```css
.t-card-tilt { perspective: 800px; }
.t-card-inner {
  transition: transform 250ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
  transform-style: preserve-3d;
}
```
