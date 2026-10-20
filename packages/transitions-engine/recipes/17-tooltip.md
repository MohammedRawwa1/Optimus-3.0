# Tooltip open/close

## When to use

Delayed fade + scale in on hover, instant out on leave. Tooltips appear after ~300ms delay to avoid flicker when the user passes through the trigger area.

## HTML usage

```html
<button class="t-tooltip-trigger" aria-describedby="tip1">
  Hover me
  <span class="t-tooltip" id="tip1" role="tooltip">Tooltip text</span>
</button>
```

## CSS

```css
.t-tooltip {
  transition:
    opacity 150ms cubic-bezier(0.22, 1, 0.36, 1) 300ms,
    transform 150ms cubic-bezier(0.22, 1, 0.36, 1) 300ms;
  transition-delay: 0s;
  will-change: transform, opacity;
}
.t-tooltip-trigger:hover .t-tooltip,
.t-tooltip-trigger:focus .t-tooltip {
  transition-delay: 300ms;
  opacity: 1;
  transform: scale(1);
}
.t-tooltip:not(.is-open) { opacity: 0; transform: scale(0.98); pointer-events: none; }
```
