/**
 * Ghost Browser Skill Registration
 *
 * Registers the Ghost Browser automation skill with the SkillRegistry
 * so it can be discovered and executed via the skills-engine.
 */

import { SkillRegistry, SkillDefinition } from '../../skill-registry.js';

const GHOST_BROWSER_SKILL: SkillDefinition = {
  name: 'ghost-browser',
  description:
    'Browser automation skill for web interaction, data extraction, ' +
    'screenshot capture, and console inspection. Supports navigation, ' +
    'clicking, typing, scrolling, and extracting page data via CSS selectors.',
  version: '1.0.0',
  author: 'MIMO 3.0',
  dependencies: [],
  tags: [
    'browser', 'automation', 'web-scraping', 'screenshot', 'crawler',
    'ghost-browser', 'navigation', 'extraction', 'testing',
  ],
  content: `
## Ghost Browser Automation Skill

Browser automation for web interaction, data extraction, and inspection.

### Capabilities

| Capability | Description |
|------------|-------------|
| Navigate | Go to URLs and load pages |
| Interact | Click, type, select, hover, scroll |
| Screenshot | Capture page screenshots |
| Extract | Extract text, HTML, attributes, tables |
| Console | Capture and analyze console logs |
| Network | Monitor network requests |

### Usage

\`\`\`typescript
import {
  createSession,
  navigate,
  interact,
  extractData,
  captureScreenshot,
} from '@optimus/skills-engine';

// Create a session
const session = createSession({
  headless: true,
  viewport: { width: 1280, height: 720 },
});

// Navigate to a page
const page = await navigate('https://example.com', session);

// Interact with elements
await interact({ action: 'click', selector: '#login-button' }, session);
await interact({ action: 'type', selector: '#username', value: 'user' }, session);

// Extract data
const data = await extractData({
  selector: '.result-item',
  extract: 'text',
  multiple: true,
  maxResults: 10,
}, session);

// Take a screenshot
const screenshot = await captureScreenshot(session);

// Analyze console errors
import { analyzeConsoleErrors } from '@optimus/skills-engine';
const analysis = analyzeConsoleErrors(session);
\`\`\`

### Configuration

- \`headless\`: Run browser in headless mode
- \`viewport\`: Browser viewport dimensions
- \`defaultTimeout\`: Default timeout for operations (ms)
- \`captureConsole\`: Capture console messages
- \`captureNetwork\`: Capture network requests
  `,
  entryPoint: 'ghost-browser:session',
};

/**
 * Register the Ghost Browser skill in the given registry
 */
export function registerGhostBrowserSkill(registry: SkillRegistry): void {
  registry.register(GHOST_BROWSER_SKILL);
}

export { GHOST_BROWSER_SKILL };
