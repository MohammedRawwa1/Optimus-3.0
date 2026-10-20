# Tabs sliding

## When to use

A moving highlight across segmented tabs/options. An active indicator slides between tab positions with a smooth ease-out.

## HTML usage

```html
<div class="t-tabs">
  <button class="t-tab is-active">Tab 1</button>
  <button class="t-tab">Tab 2</button>
  <div class="t-tab-indicator"/>
</div>
```

## CSS

```css
.t-tab-indicator {
  transition: all 250ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform, width;
}
.t-tab {
  transition: color 250ms ease;
}
```
