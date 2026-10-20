# Like button

## When to use

Like / favorite / heart buttons — anywhere a single tap flips a boolean and deserves a tiny celebration. The heart's stroke fills with color, the icon pops with an overshoot scale, and eight tiny particles sprinkle outward before fading.

Toggle `data-liked` on the button. Unliking reverses the fill without the particles — the celebration only plays on the way in.

## HTML usage

```html
<button class="t-like" data-liked="false">
  <span class="t-like-icon"><svg class="t-like-heart">…</svg></span>
  <span class="t-like-particles"><i></i>…8 total…<i></i></span>
  Like
</button>
```

Toggle `data-liked` to fill the heart + spring-pop it.

## Tunable variables

| Variable | Default | Notes |
| --- | --- | --- |
| `--like-color` | `#f40051` | Heart fill color |
| `--like-fill` | `150ms` | Fill transition duration |
| `--like-pop` | `350ms` | Pop animation duration |
| `--like-pop-ease` | `cubic-bezier(0.34, 1.96, 0.64, 1)` | Overshoot ease |
| `--like-particle-dur` | `600ms` | Particle animation duration |

```css
:root {
  --like-color: #f40051;
  --like-fill: 150ms;
  --like-pop: 350ms;
  --like-pop-ease: cubic-bezier(0.34, 1.96, 0.64, 1);
  --like-particle-dur: 600ms;
}
```

## CSS

```css
.t-like-heart { color: currentColor; transition: color var(--like-fill) ease-out; }
.t-like-heart path {
  fill: transparent; stroke: currentColor;
  transition: fill var(--like-fill) ease-out, stroke var(--like-fill) ease-out;
}
.t-like[data-liked="true"] .t-like-heart { color: var(--like-color); }
.t-like[data-liked="true"] .t-like-heart path { fill: currentColor; }
.t-like[data-liked="true"] .t-like-icon { animation: t-like-pop var(--like-pop) var(--like-pop-ease); }
@keyframes t-like-pop { 0% { transform: scale(1); } 30% { transform: scale(0.82); } 100% { transform: scale(1); } }

@media (prefers-reduced-motion: reduce) {
  .t-like-icon { animation: none !important; }
}
```

## JavaScript orchestration

None — pure CSS. Toggle `data-liked` attribute.
