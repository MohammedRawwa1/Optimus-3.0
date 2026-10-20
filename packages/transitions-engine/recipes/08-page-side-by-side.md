# Page side-by-side

## When to use

Sliding between views (list → detail, step1 → step2) where the exiting view slides out and the entering view slides in. Both layers share a horizontal slide and a subtle cross-blur.

## HTML usage

```html
<div class="t-page-container">
  <div class="t-page is-current">…</div>
  <div class="t-page is-next">…</div>
</div>
```

## CSS

```css
.t-page {
  transition:
    transform 250ms cubic-bezier(0.22, 1, 0.36, 1),
    filter 250ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 250ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform, filter, opacity;
}
.t-page.is-exit { transform: translateX(-8px); filter: blur(3px); opacity: 0; }
.t-page.is-enter { transform: translateX(8px); filter: blur(3px); opacity: 0; }
```
