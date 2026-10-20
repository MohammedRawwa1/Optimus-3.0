# Spinning counter

## When to use

Numbers that change with fanfare — points, prices, follower counts, dashboard KPIs. Each digit is a clipped vertical reel of 0-9 cells; the strip translates up through several full spins before landing on the target digit, with a per-column stagger.

## HTML usage

```html
<div class="t-reel"></div>  <!-- reels built in JS -->
```

## Tunable variables

| Variable | Default | Notes |
| --- | --- | --- |
| `--reel-dur` | `1400ms` | Full spin duration |
| `--reel-cell` | `30px` | Cell height |
| `--reel-stagger` | `90ms` | Per-column stagger |
| `--reel-ease` | `cubic-bezier(0.16, 1, 0.3, 1)` | Deceleration ease |

```css
:root {
  --reel-dur: 1400ms;
  --reel-cell: 30px;
  --reel-stagger: 90ms;
  --reel-ease: cubic-bezier(0.16, 1, 0.3, 1);
}
```

## CSS

```css
.t-reel { display: inline-flex; align-items: center; height: var(--reel-cell); font-variant-numeric: tabular-nums; }
.t-reel-col {
  position: relative; height: var(--reel-cell); overflow: hidden;
  -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 22%, #000 78%, transparent 100%);
  mask-image: linear-gradient(to bottom, transparent 0%, #000 22%, #000 78%, transparent 100%);
}
.t-reel-strip { display: flex; flex-direction: column; will-change: transform; }
.t-reel-digit { height: var(--reel-cell); display: flex; align-items: center; justify-content: center; }

@media (prefers-reduced-motion: reduce) {
  .t-reel-strip { transition: none !important; }
}
```

## JavaScript orchestration

Build one `.t-reel-col` per digit, each clipping a strip of 0-9 cells. JS drives the tween: `strip.style.transition = 'transform var(--reel-dur) var(--reel-ease) ' + (col * var(--reel-stagger)) + 'ms'` and translates the strip up by `(spins * 10 + digit) * cellHeight` pixels.
