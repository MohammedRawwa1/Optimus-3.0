# Avatar group hover

## When to use

A horizontal stack of avatars where hovering an item lifts it — the hovered avatar scales up and the adjacent items shift apart slightly.

## HTML usage

```html
<div class="t-avatar-group">
  <img class="t-avatar" src="avatar1.jpg"/>
  <img class="t-avatar" src="avatar2.jpg"/>
</div>
```

## CSS

```css
.t-avatar {
  transition: all 250ms cubic-bezier(0.34, 1.36, 0.64, 1);
  will-change: transform;
  margin-left: -8px;
}
.t-avatar:first-child { margin-left: 0; }
.t-avatar:hover { transform: translateY(-4px) scale(1.15); z-index: 1; }
.t-avatar:hover + .t-avatar { transform: translateX(4px); }
```
