# Text states swap

## When to use

Text content that changes in place — label updates, status messages, loading-to-loaded transitions. The exiting text fades while the entering text fades in, with a subtle vertical offset.

## HTML usage

```html
<span class="t-text-swap" data-text="Loading…">Loading…</span>
```

## CSS

```css
.t-text-swap {
  transition: all 150ms ease-in-out;
  will-change: transform, opacity, filter;
}

.t-text-swap.is-exiting {
  opacity: 0;
  filter: blur(2px);
  transform: translateY(-4px);
}

.t-text-swap.is-entering {
  opacity: 0;
  filter: blur(2px);
  transform: translateY(4px);
}

@media (prefers-reduced-motion: reduce) {
  .t-text-swap { transition: none !important; }
}
```

## JavaScript

```js
function swapText(el, newText) {
  el.classList.add('is-exiting');
  setTimeout(() => {
    el.textContent = newText;
    el.dataset.text = newText;
    el.classList.replace('is-exiting', 'is-entering');
    requestAnimationFrame(() => el.classList.remove('is-entering'));
  }, 75);
}
```
