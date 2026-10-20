# Plus to menu morph

## When to use

A circular trigger button morphs into the surface it opens — the trigger grows, the icon (usually a +) rotates, and the menu/list content appears. Creates a playful, integrated reveal.

## HTML usage

```html
<button class="t-morph-trigger">
  <span class="t-morph-icon">+</span>
</button>
<div class="t-morph-menu">…</div>
```

## CSS

```css
.t-morph-trigger { transition: all 250ms cubic-bezier(0.22, 1, 0.36, 1); }
.t-morph-icon { transition: transform 250ms cubic-bezier(0.22, 1, 0.36, 1); }
.t-morph-trigger.is-open { border-radius: 12px 12px 0 0; }
.t-morph-trigger.is-open .t-morph-icon { transform: rotate(45deg); }
.t-morph-menu {
  transition: all 250ms cubic-bezier(0.22, 1, 0.36, 1);
  transform-origin: top center;
}
.t-morph-menu:not(.is-open) { opacity: 0; transform: scaleY(0); }
```
