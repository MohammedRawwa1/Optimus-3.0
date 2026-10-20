# Success check

## When to use

A checkmark celebration animation — the circle draws in while the checkmark path strokes, with a gentle scale and bounce. Used for form submissions, verifications, and confirmations.

## HTML usage

```html
<div class="t-success">
  <svg class="t-success-circle" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="11" fill="none" stroke="currentColor"/>
    <path class="t-success-check" d="M7 12l3 3 7-7" fill="none" stroke="currentColor"/>
  </svg>
</div>
```

## CSS

```css
.t-success { transition: all 500ms cubic-bezier(0.34, 1.36, 0.64, 1); }
.t-success-circle { transition: all 500ms cubic-bezier(0.34, 1.36, 0.64, 1); }
.t-success-check {
  stroke-dasharray: 20;
  stroke-dashoffset: 20;
  transition: stroke-dashoffset 400ms cubic-bezier(0.22, 1, 0.36, 1) 100ms;
}
.t-success.is-visible .t-success-check { stroke-dashoffset: 0; }
```
