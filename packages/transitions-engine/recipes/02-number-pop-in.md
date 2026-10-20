# Number pop-in

## When to use

Animated number or digit updates in counters, stats, prices, scores, or any numerical display that changes value. The old number transitions out while the new one pops in.

## HTML usage

```html
<span class="t-number" data-value="42">42</span>
```

Update the `data-value` and text content to trigger the animation.

## CSS

```css
.t-number {
  transition: all 250ms cubic-bezier(0.34, 1.36, 0.64, 1);
  will-change: transform, opacity;
}

.t-number.is-updating {
  opacity: 0;
  transform: translateY(-4px) scale(0.85);
}

@media (prefers-reduced-motion: reduce) {
  .t-number { transition: none !important; }
}
```

## JavaScript orchestration

```js
function updateNumber(el, newValue) {
  el.classList.add('is-updating');
  requestAnimationFrame(() => {
    el.textContent = newValue;
    el.dataset.value = newValue;
    el.classList.remove('is-updating');
  });
}
```
