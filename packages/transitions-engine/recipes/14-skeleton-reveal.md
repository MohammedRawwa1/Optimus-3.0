# Skeleton reveal

## When to use

Placeholder pulses (skeleton loading) then swaps to real content with a blur-to-clear cross-fade. Used on cards, lists, and detail panels while data loads.

## HTML usage

```html
<div class="t-skeleton">
  <div class="t-skeleton-placeholder">…</div>
  <div class="t-skeleton-content">Real content here…</div>
</div>
```

## CSS

```css
.t-skeleton-placeholder {
  transition: opacity 400ms cubic-bezier(0.22, 1, 0.36, 1);
}
.t-skeleton-content {
  transition: opacity 400ms cubic-bezier(0.22, 1, 0.36, 1), filter 400ms ease;
}
.t-skeleton.is-loaded .t-skeleton-placeholder { opacity: 0; }
.t-skeleton:not(.is-loaded) .t-skeleton-content { opacity: 0; filter: blur(2px); }
```
