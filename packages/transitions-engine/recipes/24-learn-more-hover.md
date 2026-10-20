# Learn more hover

## When to use

"Learn more", "See all", "Continue" — inline links or buttons with a trailing chevron that should acknowledge hover. The chevron slides toward the text's reading direction while its two arms spread apart into a full arrow, then eases back on exit.

## HTML usage

```html
<button class="t-learn">Learn more
  <span class="t-learn-chevron"><svg viewBox="0 0 16 16">
    <path class="t-learn-arm t-learn-arm-top" d="M6 4L10 8"/>
    <path class="t-learn-arm t-learn-arm-bot" d="M10 8L6 12"/>
  </svg></span>
</button>
```

## Tunable variables

| Variable | Default | Notes |
| --- | --- | --- |
| `--learn-shift` | `2px` | Chevron translate distance |
| `--learn-spread` | `8deg` | Arm rotation angle |
| `--learn-in` | `350ms` | Hover-in duration |
| `--learn-out` | `350ms` | Hover-out duration |
| `--learn-ease` | `cubic-bezier(0.22, 1, 0.36, 1)` | Smooth ease-out |

```css
:root {
  --learn-shift: 2px;
  --learn-spread: 8deg;
  --learn-in: 350ms;
  --learn-out: 350ms;
  --learn-ease: cubic-bezier(0.22, 1, 0.36, 1);
}
```

## CSS

```css
.t-learn-chevron {
  display: inline-flex;
  transform: translateX(0);
  transition: transform var(--learn-out) var(--learn-ease);
}
.t-learn-arm {
  transform-box: view-box;
  transform-origin: 10px 8px;
  vector-effect: non-scaling-stroke;
  transition: transform var(--learn-out) var(--learn-ease);
}
.t-learn:hover .t-learn-chevron { transform: translateX(var(--learn-shift)); transition-duration: var(--learn-in); }
.t-learn:hover .t-learn-arm { transition-duration: var(--learn-in); }
.t-learn:hover .t-learn-arm-top { transform: rotate(var(--learn-spread)); }
.t-learn:hover .t-learn-arm-bot { transform: rotate(calc(var(--learn-spread) * -1)); }

@media (prefers-reduced-motion: reduce) {
  .t-learn-chevron, .t-learn-arm { transition: none !important; }
}
```

## JavaScript orchestration

None — pure CSS.
