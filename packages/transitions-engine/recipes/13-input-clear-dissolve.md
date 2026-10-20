# Input clear dissolve

## When to use

Clearing a text field — the content dissolves out (fade + blur) and the field resets. Often paired with a clear button that appears when the input has content.

## HTML usage

```html
<div class="t-input-wrap">
  <input class="t-input-clear" type="text" value="Type here"/>
  <button class="t-clear-btn">✕</button>
</div>
```

## CSS

```css
.t-input-clear { transition: all 400ms cubic-bezier(0.22, 1, 0.36, 1); }
.t-input-clear.is-clearing { opacity: 0; filter: blur(2px); }
.t-clear-btn { transition: all 250ms cubic-bezier(0.22, 1, 0.36, 1); }
.t-clear-btn.is-hidden { opacity: 0; transform: scale(0); pointer-events: none; }
```
