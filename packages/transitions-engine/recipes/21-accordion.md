# Accordion expand

## When to use

A collapsible body that grows/shrinks in height. The content area expands with a smooth height transition. Pure CSS — uses `grid-template-rows` for the height animation.

## HTML usage

```html
<div class="t-accordion">
  <button class="t-accordion-trigger">Section title</button>
  <div class="t-accordion-content">
    <div class="t-accordion-body">…</div>
  </div>
</div>
```

## CSS

```css
.t-accordion-content {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows 250ms cubic-bezier(0.22, 1, 0.36, 1);
}
.t-accordion.is-open .t-accordion-content { grid-template-rows: 1fr; }
.t-accordion-body { overflow: hidden; }
```
