# Icon swap

## When to use

Two icons cross-fade in the same slot — play/pause, open/closed, like/unlike. The exiting icon fades out while the entering one fades in, both with a small blur and scale.

## HTML usage

```html
<button class="t-icon-swap">
  <svg class="t-icon t-icon-play">…</svg>
  <svg class="t-icon t-icon-pause">…</svg>
</button>
```

## CSS

```css
.t-icon {
  transition:
    opacity 250ms ease-in-out,
    transform 250ms ease-in-out,
    filter 250ms ease-in-out;
  will-change: transform, opacity, filter;
  grid-area: 1 / 1;
}
.t-icon.is-hidden { opacity: 0; transform: scale(0.25); filter: blur(2px); }
```
