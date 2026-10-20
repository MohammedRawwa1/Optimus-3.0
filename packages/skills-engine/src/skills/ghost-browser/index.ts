/**
 * Ghost Browser Skill — Browser Automation
 *
 * Provides browser automation capabilities for web scraping, page interaction,
 * screenshot capture, console inspection, and data extraction.
 */

export {
  createSession,
  navigate,
  interact,
  captureScreenshot,
  extractData,
  getConsoleLogs,
  analyzeConsoleErrors,
  getSessionSummary,
  closeSession,
  isPlaywrightAvailable,
} from './automation.js';

export type {
  BrowserConfig,
  NavigationResult,
  ConsoleMessage,
  NetworkRequest,
  ScreenshotResult,
  PageInteraction,
  ExtractionConfig,
  ExtractionResult,
  AutomationSession,
} from './automation.js';

// BrowserDriver (Phase 4.5 — Playwright-backed real browser)
export {
  BrowserDriver,
  getGlobalDriver,
  resetGlobalDriver,
} from './browser-driver.js';

export type {
  BrowserDriverConfig,
  PageInfo,
  ExtractedElement,
} from './browser-driver.js';
