# Toggle

## When to use

On/off switches — settings rows, theme toggles, feature flags. The thumb travels across the track with a two-step overshoot (past the end, back, settle) while the track color cross-fades.

## HTML usage

```html
<button class="t-toggle" role="switch" data-on="false">
  <span class="t-toggle-thumb"></span>
</button>
```

Toggle `data-on`. Add `.is-init` on first interaction.

## Tunable variables

| Variable | Default | Notes |
| --- | --- | --- |
| `--toggle-dur` | `350ms` | Animation duration |
| `--toggle-travel` | `14.66px` | Thumb travel distance |
| `--toggle-ease` | `cubic-bezier(0.34, 1.35, 0.64, 1)` | Overshoot ease |

```css
:root {
  --toggle-dur: 350ms;
  --toggle-travel: 14.66px;
  --toggle-ease: cubic-bezier(0.34, 1.35, 0.64, 1);
}
```

## CSS

```css
.t-toggle { transition: background 0ms var(--toggle-ease); }
.t-toggle-thumb { translate: 0 0; will-change: translate; }
.t-toggle[data-on="true"] .t-toggle-thumb { translate: var(--toggle-travel) 0; }
.t-toggle.is-init[data-on="true"] .t-toggle-thumb { animation: t-toggle-on var(--toggle-dur) var(--toggle-ease) both; }
.t-toggle.is-init[data-on="false"] .t-toggle-thumb { animation: t-toggle-off var(--toggle-dur) var(--toggle-ease) both; }

@keyframes t-toggle-on {
  0% { translate: 0 0; }
  55% { translate: calc(var(--toggle-travel) + 1px) 0; }
  80% { translate: calc(var(--toggle-travel) - 0px) 0; }
  100% { translate: var(--toggle-travel) 0; }
}
@keyframes t-toggle-off {
  0% { translate: var(--toggle-travel) 0; }
  55% { translate: -1px 0; }
  80% { translate: 0px 0; }
  100% { translate: 0 0; }
}

@media (prefers-reduced-motion: reduce) {
  .t-toggle-thumb { animation: none !important; }
}
```

## JavaScript orchestration

None — pure CSS. Toggle `data-on` attribute.
