# Panel reveal

## When to use

A surface that slides into a region (side panel, drawer, bottom sheet) with a cross-blur — slides in from the edge while the content gains clarity.

## HTML usage

```html
<div class="t-panel-backdrop">
  <aside class="t-panel">…</aside>
</div>
```

## CSS

```css
.t-panel {
  transition:
    transform 400ms cubic-bezier(0.22, 1, 0.36, 1),
    filter 400ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 400ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform, filter, opacity;
}
.t-panel-backdrop:not(.is-open) .t-panel {
  transform: translateX(100%);
  filter: blur(2px);
  opacity: 0;
}
.t-panel-backdrop.is-closing .t-panel {
  transition-duration: 150ms;
  transform: translateX(100%);
  filter: blur(2px);
  opacity: 0;
}
```
