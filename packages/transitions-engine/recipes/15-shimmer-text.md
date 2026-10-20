# Shimmer text

## When to use

In-progress or "thinking" text shimmer — a subtle horizontal gradient sweep across placeholder or loading text. Indicates that content is being generated.

## HTML usage

```html
<p class="t-shimmer">Generating response…</p>
```

## CSS

```css
@keyframes t-shimmer-sweep {
  0% { background-position: -200% 0; }
  100% { background-position: 200% 0; }
}
.t-shimmer {
  background: linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.4) 50%, transparent 100%);
  background-size: 200% 100%;
  animation: t-shimmer-sweep 1.5s ease-in-out infinite;
  color: transparent;
  -webkit-background-clip: text;
  background-clip: text;
}
```
