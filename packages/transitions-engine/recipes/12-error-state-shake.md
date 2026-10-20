# Error state shake

## When to use

Invalid-input shake animation — a horizontal shake on the element, typically on form validation errors. Multi-segment shake with small, quick translations.

## HTML usage

```html
<input class="t-shake" type="email" required/>
```

## CSS

```css
@keyframes t-shake {
  0%, 100% { transform: translateX(0); }
  20% { transform: translateX(-6px); }
  40% { transform: translateX(6px); }
  60% { transform: translateX(-4px); }
  80% { transform: translateX(4px); }
}
.t-shake.is-error {
  animation: t-shake 80ms linear 3;
  border-color: #ef4444;
}
```
