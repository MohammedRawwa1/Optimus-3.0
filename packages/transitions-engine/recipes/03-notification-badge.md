# Notification badge

## When to use

A small dot, badge, or counter that appears on a trigger element (bell icon, avatar, menu item) to indicate new content or status changes.

## HTML usage

```html
<button class="t-badge-trigger">
  <span class="t-badge" data-count="3">3</span>
</button>
```

## CSS

```css
.t-badge {
  transition: all 500ms cubic-bezier(0.34, 1.36, 0.64, 1);
  will-change: transform, opacity;
}

.t-badge.is-hidden {
  transform: scale(0);
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .t-badge { transition: none !important; }
}
```

## JavaScript

```js
function setBadgeCount(el, count) {
  if (count <= 0) {
    el.classList.add('is-hidden');
  } else {
    el.textContent = count;
    el.dataset.count = count;
    el.classList.remove('is-hidden');
  }
}
```
