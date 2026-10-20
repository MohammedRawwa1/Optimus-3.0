# Menu dropdown

## When to use

An anchored surface (dropdown menu, popover, select) that grows from its trigger. Opens with a fast scale+opacity, closes quickly with just opacity.

## HTML usage

```html
<div class="t-dropdown">
  <button class="t-dropdown-trigger">Menu</button>
  <div class="t-dropdown-menu">
    <a href="#">Item 1</a>
    <a href="#">Item 2</a>
  </div>
</div>
```

## CSS

```css
.t-dropdown-menu {
  transition:
    opacity 250ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 250ms cubic-bezier(0.22, 1, 0.36, 1);
  transform-origin: top center;
  will-change: transform, opacity;
}

.t-dropdown-menu:not(.is-open) {
  opacity: 0;
  transform: scale(0.97) translateY(-4px);
  pointer-events: none;
}

.t-dropdown-menu.is-closing {
  transition-duration: 150ms;
  opacity: 0;
  transform: scale(0.99) translateY(-2px);
}

@media (prefers-reduced-motion: reduce) {
  .t-dropdown-menu { transition: none !important; }
}
```
