# Checkbox check

## When to use

Checkboxes, to-do completion, multi-select rows — any boolean control where the checked state should feel earned. The box's background fills first, then the checkmark draws itself via stroke-dashoffset after a short delay; unchecking reverses quickly with no draw.

## HTML usage

```html
<button class="t-check" role="checkbox" aria-checked="false">
  <svg viewBox="0 0 10.1668 10.1668">
    <path d="M1 5.52L3.92 9.17L9.17 1"/>
  </svg>
</button>
```

Toggle `aria-checked`. Set `--check-len` to the path's `getTotalLength()`.

## Tunable variables

| Variable | Default | Notes |
| --- | --- | --- |
| `--check-box` | `150ms` | Box fill duration |
| `--check-draw` | `350ms` | Checkmark draw duration |
| `--check-delay` | `0ms` | Draw delay |
| `--check-ease` | `cubic-bezier(0.22, 1, 0.36, 1)` | Smooth ease-out |

```css
:root {
  --check-box: 150ms;
  --check-draw: 350ms;
  --check-delay: 0ms;
  --check-ease: cubic-bezier(0.22, 1, 0.36, 1);
}
```

## CSS

```css
.t-check {
  transition:
    background var(--check-box) var(--check-ease),
    box-shadow var(--check-box) var(--check-ease);
}
.t-check svg path {
  stroke-dasharray: var(--check-len, 15);
  stroke-dashoffset: var(--check-len, 15);
  transition: stroke-dashoffset var(--check-box) var(--check-ease);
}
.t-check[aria-checked="true"] svg path {
  stroke-dashoffset: 0;
  transition: stroke-dashoffset var(--check-draw) var(--check-ease) var(--check-delay);
}

@media (prefers-reduced-motion: reduce) {
  .t-check, .t-check svg path { transition: none !important; }
}
```

## JavaScript orchestration

None — pure CSS. Toggle `aria-checked` attribute.
