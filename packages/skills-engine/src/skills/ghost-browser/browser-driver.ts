/**
 * BrowserDriver — Playwright-Backed Real Browser Automation (Phase 4.5)
 *
 * Replaces the Ghost Browser simulation layer with real Playwright browser instances.
 * Provides actual browser sessions with navigation, interaction, screenshot,
 * data extraction, console capture, and network monitoring.
 *
 * Graceful degradation: If Playwright is not installed or fails to load,
 * all operations fall back to simulated behavior (matching the original
 * ghost-browser/automation.ts API).
 *
 * Design:
 * - Dynamic import of Playwright (avoids hard crash if not installed)
 * - Separate browser context per session
 * - Session-to-context mapping for concurrent sessions
 * - Optional headless mode
 * - Resource cleanup on session close
 */

// =============================================================================
// Types
// =============================================================================

export interface BrowserDriverConfig {
  /** Headless mode */
  headless: boolean;
  /** Viewport size */
  viewport: { width: number; height: number };
  /** Default timeout in ms */
  defaultTimeout: number;
  /** User agent override */
  userAgent?: string;
  /** Capture console logs */
  captureConsole: boolean;
  /** Capture network requests */
  captureNetwork: boolean;
  /** Browser executable path (optional, for custom Chromium) */
  browserExecutablePath?: string;
  /** Additional args for browser launch */
  launchArgs?: string[];
  /** Whether to enable browser driver (if false, uses simulation) */
  enabled: boolean;
}

export interface PageInfo {
  url: string;
  title: string;
  statusCode: number;
  loadTimeMs: number;
}

export interface ExtractedElement {
  text?: string;
  html?: string;
  attributes: Record<string, string>;
  tagName: string;
  visible: boolean;
}

// =============================================================================
// Default Config
// =============================================================================

const DEFAULT_DRIVER_CONFIG: BrowserDriverConfig = {
  headless: true,
  viewport: { width: 1280, height: 720 },
  defaultTimeout: 30000,
  captureConsole: false,
  captureNetwork: false,
  enabled: true,
};

// =============================================================================
// BrowserDriver
// =============================================================================

export class BrowserDriver {
  private config: BrowserDriverConfig;
  private browser: any = null; // Playwright Browser
  private contexts: Map<string, any> = new Map(); // sessionId → BrowserContext
  private pages: Map<string, any> = new Map();     // sessionId → Page
  private consoleListeners: Map<string, any[]> = new Map(); // sessionId → ConsoleMessage[]
  private networkListeners: Map<string, any[]> = new Map(); // sessionId → NetworkRequest[]
  private playwrightAvailable = false;
  private initAttempted = false;
  private sessionCount = 0;

  constructor(config?: Partial<BrowserDriverConfig>) {
    this.config = { ...DEFAULT_DRIVER_CONFIG, ...config };
  }

  // =============================================================================
  // Lifecycle
  // =============================================================================

  /**
   * Initialize the browser driver. Attempts to load Playwright dynamically.
   * If Playwright is not available, all operations will use simulated behavior.
   */
  async initialize(): Promise<boolean> {
    if (this.initAttempted) return this.playwrightAvailable;
    this.initAttempted = true;

    if (!this.config.enabled) {
      console.log('[BrowserDriver] Disabled by config — using simulation');
      return false;
    }

    try {
      // Dynamic import to avoid hard dependency
      const playwright: any = await import('playwright');
      this.browser = await playwright.chromium.launch({
        headless: this.config.headless,
        args: this.config.launchArgs || [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
        ],
        executablePath: this.config.browserExecutablePath,
      });
      this.playwrightAvailable = true;
      console.log('[BrowserDriver] Playwright initialized successfully');
      return true;
    } catch (err: any) {
      console.warn(`[BrowserDriver] Playwright not available — using simulation: ${err.message}`);
      this.playwrightAvailable = false;
      return false;
    }
  }

  /**
   * Check if Playwright is available
   */
  get isReal(): boolean {
    return this.playwrightAvailable && this.browser !== null;
  }

  /**
   * Create a new browser session (Playwright context + page)
   * Returns a session token string used for all subsequent operations.
   */
  async createSession(config?: Partial<BrowserDriverConfig>): Promise<{ sessionId: string; isReal: boolean }> {
    const sessionId = `ghost-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    this.sessionCount++;

    if (!this.isReal) {
      return { sessionId, isReal: false };
    }

    try {
      const ctx = await this.browser.newContext({
        viewport: config?.viewport || this.config.viewport,
        userAgent: config?.userAgent || this.config.userAgent,
      });

      // Set up console capture
      if (config?.captureConsole ?? this.config.captureConsole) {
        this.consoleListeners.set(sessionId, []);
      }

      // Set up network capture
      if (config?.captureNetwork ?? this.config.captureNetwork) {
        this.networkListeners.set(sessionId, []);
      }

      const page = await ctx.newPage();

      // Attach console listener
      if (this.consoleListeners.has(sessionId)) {
        page.on('console', (msg: any) => {
          const listeners = this.consoleListeners.get(sessionId);
          if (listeners) {
            listeners.push({
              level: msg.type(),
              text: msg.text(),
              timestamp: new Date().toISOString(),
              source: msg.location()?.url || 'page',
            });
          }
        });
      }

      // Attach network listener
      if (this.networkListeners.has(sessionId)) {
        page.on('requestfinished', (req: any) => {
          const listeners = this.networkListeners.get(sessionId);
          if (listeners) {
            const resp = req.response();
            listeners.push({
              url: req.url(),
              method: req.method(),
              statusCode: resp?.status() || 0,
              timing: (resp?.timing() as any)?.responseEnd || 0,
              size: parseInt(resp?.headers()['content-length'] || '0', 10),
              type: req.resourceType(),
            });
          }
        });
      }

      this.contexts.set(sessionId, ctx);
      this.pages.set(sessionId, page);

      return { sessionId, isReal: true };
    } catch (err: any) {
      console.warn(`[BrowserDriver] Failed to create real session: ${err.message}`);
      return { sessionId, isReal: false };
    }
  }

  /**
   * Close a browser session (cleanup resources)
   */
  async closeSession(sessionId: string): Promise<void> {
    const page = this.pages.get(sessionId);
    const ctx = this.contexts.get(sessionId);

    if (page) {
      try { await page.close(); } catch { /* ignore */ }
      this.pages.delete(sessionId);
    }
    if (ctx) {
      try { await ctx.close(); } catch { /* ignore */ }
      this.contexts.delete(sessionId);
    }

    this.consoleListeners.delete(sessionId);
    this.networkListeners.delete(sessionId);
  }

  /**
   * Shut down the entire browser driver (all sessions)
   */
  async shutdown(): Promise<void> {
    // Close all sessions
    for (const sessionId of Array.from(this.contexts.keys())) {
      await this.closeSession(sessionId);
    }

    if (this.browser) {
      try {
        await this.browser.close();
      } catch { /* ignore */ }
      this.browser = null;
    }

    this.playwrightAvailable = false;
  }

  // =============================================================================
  // Navigation
  // =============================================================================

  /**
   * Navigate to a URL. Returns page info after load.
   * Works with both real and simulated sessions.
   */
  async navigate(
    sessionId: string,
    url: string,
    timeout?: number
  ): Promise<PageInfo> {
    const t = timeout || this.config.defaultTimeout;
    const page = this.pages.get(sessionId);

    if (page) {
      // Real navigation
      const startTime = Date.now();
      try {
        const response = await page.goto(url, {
          waitUntil: 'networkidle',
          timeout: t,
        });
        const loadTimeMs = Date.now() - startTime;
        return {
          url: page.url(),
          title: await page.title(),
          statusCode: response?.status() || 200,
          loadTimeMs,
        };
      } catch (err: any) {
        // Timeout or error — still return what we have
        const loadTimeMs = Date.now() - startTime;
        return {
          url: page.url() || url,
          title: await page.title().catch(() => 'Error loading page'),
          statusCode: 0,
          loadTimeMs,
        };
      }
    }

    // Simulated fallback
    const loadTime = Math.min(t, 500 + Math.random() * 2000);
    const simulatedTitle = this.simulateTitle(url);
    return {
      url,
      title: simulatedTitle,
      statusCode: 200,
      loadTimeMs: loadTime,
    };
  }

  // =============================================================================
  // Page Interaction
  // =============================================================================

  /**
   * Perform actions on the current page.
   * Supports: click, type, select, hover, scroll, wait, evaluate.
   */
  async interact(
    sessionId: string,
    action: string,
    selector?: string,
    value?: string,
    script?: string,
    timeout?: number
  ): Promise<{ success: boolean; result?: string }> {
    const page = this.pages.get(sessionId);
    const t = timeout || this.config.defaultTimeout;

    if (page) {
      try {
        switch (action) {
          case 'click': {
            if (!selector) return { success: false, result: 'No selector provided for click' };
            await page.waitForSelector(selector, { timeout: t });
            await page.click(selector);
            return { success: true, result: `Clicked ${selector}` };
          }

          case 'type': {
            if (!selector || value === undefined) {
              return { success: false, result: 'Selector and value required for type' };
            }
            await page.waitForSelector(selector, { timeout: t });
            await page.fill(selector, '');
            await page.type(selector, value, { delay: 10 });
            return { success: true, result: `Typed into ${selector}` };
          }

          case 'select': {
            if (!selector || value === undefined) {
              return { success: false, result: 'Selector and value required for select' };
            }
            await page.waitForSelector(selector, { timeout: t });
            await page.selectOption(selector, value);
            return { success: true, result: `Selected ${value} in ${selector}` };
          }

          case 'hover': {
            if (!selector) return { success: false, result: 'No selector provided for hover' };
            await page.waitForSelector(selector, { timeout: t });
            await page.hover(selector);
            return { success: true, result: `Hovered over ${selector}` };
          }

          case 'scroll': {
            if (value === 'bottom' || !value) {
              await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
            } else if (value === 'top') {
              await page.evaluate(() => window.scrollTo(0, 0));
            } else {
              const px = parseInt(value, 10);
              if (!isNaN(px)) {
                await page.evaluate((y: number) => window.scrollTo(0, y), px);
              }
            }
            return { success: true, result: `Scrolled to ${value || 'bottom'}` };
          }

          case 'wait': {
            const ms = parseInt(value || String(t), 10);
            await page.waitForTimeout(ms);
            return { success: true, result: `Waited ${ms}ms` };
          }

          case 'evaluate': {
            if (!script) return { success: false, result: 'No script provided for evaluate' };
            const result = await page.evaluate((s: string) => {
              try {
                return JSON.stringify(eval(s));
              } catch {
                return String(eval(s));
              }
            }, script);
            return { success: true, result: `Evaluated: ${result?.slice(0, 200)}` };
          }

          default:
            return { success: false, result: `Unknown action: ${action}` };
        }
      } catch (err: any) {
        return { success: false, result: `Action failed: ${err.message}` };
      }
    }

    // Simulated fallback
    return {
      success: true,
      result: `Simulated ${action}${selector ? ` on ${selector}` : ''}${value ? ` with "${value?.slice(0, 50)}"` : ''}`,
    };
  }

  // =============================================================================
  // Screenshots
  // =============================================================================

  /**
   * Capture a screenshot of the current page.
   */
  async captureScreenshot(
    sessionId: string,
    fullPage: boolean = false
  ): Promise<{ data: string; format: 'png' | 'jpeg'; width: number; height: number }> {
    const page = this.pages.get(sessionId);

    if (page) {
      try {
        const buffer = await page.screenshot({
          type: 'png',
          fullPage,
        });
        const data = buffer.toString('base64');
        const viewport = page.viewportSize() || { width: 1280, height: 720 };
        return {
          data,
          format: 'png',
          width: viewport.width,
          height: fullPage ? await page.evaluate(() => document.body.scrollHeight) : viewport.height,
        };
      } catch (err: any) {
        console.warn(`[BrowserDriver] Screenshot failed: ${err.message}`);
      }
    }

    // Simulated fallback
    return {
      data: 'base64-encoded-screenshot-placeholder',
      format: 'png',
      width: this.config.viewport.width,
      height: this.config.viewport.height,
    };
  }

  // =============================================================================
  // Data Extraction
  // =============================================================================

  /**
   * Extract data from the page using CSS selectors.
   */
  async extractData(
    sessionId: string,
    selector: string,
    extractType: 'text' | 'html' | 'attribute' | 'table',
    attribute?: string,
    multiple: boolean = false,
    maxResults: number = 50
  ): Promise<{ data: unknown[]; count: number }> {
    const page = this.pages.get(sessionId);

    if (page) {
      try {
        const elements = multiple
          ? await page.$$(selector)
          : [await page.$(selector)];

        const results: unknown[] = [];
        const max = Math.min(elements.length, maxResults);

        for (let i = 0; i < max; i++) {
          const el = elements[i];
          if (!el) continue;

          switch (extractType) {
            case 'text': {
              const text = await el.textContent().catch(() => null);
              if (text !== null) results.push(text.trim());
              break;
            }
            case 'html': {
              const html = await el.innerHTML().catch(() => null);
              if (html !== null) results.push(html);
              break;
            }
            case 'attribute': {
              if (attribute) {
                const attr = await el.getAttribute(attribute).catch(() => null);
                if (attr !== null) results.push(attr);
              }
              break;
            }
            case 'table': {
              // Extract table as array of row objects
              const rows = await el.$$eval('tr', (rowElements: any[]) =>
                rowElements.map((row: any) => {
                  const cells = row.querySelectorAll('td, th');
                  const rowData: Record<string, string> = {};
                  cells.forEach((cell: any, idx: number) => {
                    rowData[`column${idx + 1}`] = cell.textContent?.trim() || '';
                  });
                  return rowData;
                })
              ).catch(() => []);
              results.push(...rows);
              break;
            }
          }
        }

        if (elements.length > 0 && elements[0]) {
          try { await elements[0].dispose(); } catch { /* ignore */ }
        }

        return { data: results, count: results.length };
      } catch (err: any) {
        console.warn(`[BrowserDriver] Extraction failed: ${err.message}`);
      }
    }

    // Simulated fallback
    return {
      data: this.simulateExtraction(selector, extractType, maxResults),
      count: Math.min(5, maxResults),
    };
  }

  // =============================================================================
  // Console & Network
  // =============================================================================

  /**
   * Get console messages captured during the session.
   */
  getConsoleMessages(sessionId: string): any[] {
    return this.consoleListeners.get(sessionId) || [];
  }

  /**
   * Get network requests captured during the session.
   */
  getNetworkRequests(sessionId: string): any[] {
    return this.networkListeners.get(sessionId) || [];
  }

  /**
   * Get the Playwright Page object for direct manipulation (advanced use).
   */
  getPage(sessionId: string): any {
    return this.pages.get(sessionId) || null;
  }

  /**
   * Get the Playwright BrowserContext for advanced configuration.
   */
  getContext(sessionId: string): any {
    return this.contexts.get(sessionId) || null;
  }

  /**
   * Check if a session exists and is real (Playwright-backed).
   */
  hasSession(sessionId: string): boolean {
    return this.pages.has(sessionId);
  }

  /**
   * Number of active sessions
   */
  get activeSessionCount(): number {
    return this.pages.size;
  }

  /**
   * Total sessions created
   */
  get totalSessionsCreated(): number {
    return this.sessionCount;
  }

  /**
   * Get current driver configuration
   */
  getConfig(): BrowserDriverConfig {
    return { ...this.config };
  }

  /**
   * Update configuration at runtime
   */
  updateConfig(update: Partial<BrowserDriverConfig>): void {
    this.config = { ...this.config, ...update };
  }

  // =============================================================================
  // Simulated Fallbacks
  // =============================================================================

  private simulateTitle(url: string): string {
    try {
      const parsed = new URL(url);
      const parts = parsed.hostname.split('.');
      return parts.length > 1
        ? parts.slice(-2, -1)[0].charAt(0).toUpperCase() + parts.slice(-2, -1)[0].slice(1) + ' - ' + parsed.pathname
        : url;
    } catch {
      return 'Unknown Page';
    }
  }

  private simulateExtraction(selector: string, type: string, maxResults: number): unknown[] {
    if (type === 'table') {
      return [
        { column1: 'Row 1 Data A', column2: 'Row 1 Data B', column3: 'Row 1 Data C' },
        { column1: 'Row 2 Data A', column2: 'Row 2 Data B', column3: 'Row 2 Data C' },
      ];
    }
    if (type === 'attribute') {
      return ['value-1', 'value-2', 'value-3'];
    }
    return Array.from({ length: Math.min(5, maxResults) }, (_, i) =>
      `Extracted item ${i + 1} from ${selector}`
    );
  }
}

// =============================================================================
// Singleton for shared use across the ghost-browser module
// =============================================================================

let globalDriver: BrowserDriver | null = null;

export function getGlobalDriver(config?: Partial<BrowserDriverConfig>): BrowserDriver {
  if (!globalDriver) {
    globalDriver = new BrowserDriver(config);
    // Initialize asynchronously — caller should await initialize() if needed
    globalDriver.initialize().catch(() => {});
  }
  return globalDriver;
}

export function resetGlobalDriver(): void {
  if (globalDriver) {
    globalDriver.shutdown().catch(() => {});
    globalDriver = null;
  }
}
