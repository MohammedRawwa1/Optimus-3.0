# Modal open/close

## When to use

A centered dialog that scales up on open, softer scale-down on close. The backdrop fades in/out. Open is deliberate (250ms), close is snappy (150ms).

## HTML usage

```html
<div class="t-modal-overlay">
  <div class="t-modal">…</div>
</div>
```

## CSS

```css
.t-modal-overlay {
  transition: opacity 250ms ease;
}
.t-modal-overlay:not(.is-open) { opacity: 0; pointer-events: none; }

.t-modal {
  transition:
    opacity 250ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 250ms cubic-bezier(0.22, 1, 0.36, 1);
}
.t-modal-overlay:not(.is-open) .t-modal {
  opacity: 0;
  transform: scale(0.96);
}
.t-modal-overlay.is-closing .t-modal {
  transition-duration: 150ms;
  opacity: 0;
  transform: scale(0.96);
}
```
