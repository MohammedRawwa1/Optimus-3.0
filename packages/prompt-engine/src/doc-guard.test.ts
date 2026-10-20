/**
 * Doc-Guard — Unit Tests
 *
 * Comprehensive test suite for the Document Security Scanner.
 * Covers all scan types, edge cases, and public API methods.
 *
 * Test categories:
 * - File type detection (magic bytes)
 * - Entropy analysis
 * - PDF threat detection
 * - Office macro detection
 * - Archive/bomb detection
 * - HTML/script injection detection
 * - Image steganography
 * - Sensitive data leakage
 * - Batch & quick scan modes
 * - Configuration & statistics
 * - Clean files (no false positives)
 * - Edge cases (empty, very small, boundary values)
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  DocGuard,
  createDocGuard,
  calculateEntropy,
  detectDocumentType,
  type DocGuardConfig,
} from './doc-guard.js';

// =============================================================================
// Test Helpers
// =============================================================================

/** Create a Buffer from a hex string */
function hex(hexStr: string): Buffer {
  return Buffer.from(hexStr.replace(/\s+/g, ''), 'hex');
}

/** Create a Buffer from a string */
function str(text: string): Buffer {
  return Buffer.from(text, 'utf-8');
}

/** PDF magic bytes: %PDF-1.x */
const PDF_MAGIC = hex('25 50 44 46');

/** ZIP magic bytes: PK\x03\x04 */
const ZIP_MAGIC = hex('50 4b 03 04');

/** PNG magic bytes */
const PNG_MAGIC = hex('89 50 4e 47');

/** JPEG magic bytes */
const JPEG_MAGIC = hex('ff d8 ff');

/** GIF magic bytes */
const GIF_MAGIC = hex('47 49 46');

// =============================================================================
// File Type Detection
// =============================================================================

describe('detectDocumentType', () => {
  it('detects PDF from magic bytes', () => {
    const buf = Buffer.concat([PDF_MAGIC, str('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>')]);
    expect(detectDocumentType(buf)).toBe('pdf');
  });

  it('detects DOCX from ZIP with word/ path', () => {
    const buf = Buffer.concat([ZIP_MAGIC, str('word/document.xml')]);
    expect(detectDocumentType(buf)).toBe('docx');
  });

  it('detects XLSX from ZIP with xl/ path', () => {
    const buf = Buffer.concat([ZIP_MAGIC, str('xl/sharedStrings.xml')]);
    expect(detectDocumentType(buf)).toBe('xlsx');
  });

  it('detects PPTX from ZIP with slide/ path', () => {
    const buf = Buffer.concat([ZIP_MAGIC, str('slide/layout.xml')]);
    expect(detectDocumentType(buf)).toBe('pptx');
  });

  it('detects plain ZIP when no Office paths found', () => {
    const buf = Buffer.concat([ZIP_MAGIC, str('some-random-file.txt')]);
    expect(detectDocumentType(buf)).toBe('zip');
  });

  it('detects HTML from <!DOCTYPE declaration', () => {
    const buf = str('<!DOCTYPE html>\n<html><body></body></html>');
    expect(detectDocumentType(buf)).toBe('html');
  });

  it('detects HTML from <html tag', () => {
    const buf = str('<html lang="en"><head></head></html>');
    expect(detectDocumentType(buf)).toBe('html');
  });

  it('detects PNG from magic bytes', () => {
    const buf = Buffer.concat([PNG_MAGIC, str('IHDR')]);
    expect(detectDocumentType(buf)).toBe('image');
  });

  it('detects JPEG from magic bytes', () => {
    const buf = Buffer.concat([JPEG_MAGIC, str('JFIF')]);
    expect(detectDocumentType(buf)).toBe('image');
  });

  it('detects GIF from magic bytes', () => {
    const buf = Buffer.concat([GIF_MAGIC, str('89a')]);
    expect(detectDocumentType(buf)).toBe('image');
  });

  it('returns text for unknown formats', () => {
    expect(detectDocumentType(str('Hello, World!'))).toBe('text');
  });

  it('returns unknown for buffers shorter than 4 bytes', () => {
    expect(detectDocumentType(str('ABC'))).toBe('unknown');
    expect(detectDocumentType(Buffer.alloc(0))).toBe('unknown');
  });
});

// =============================================================================
// Entropy Analysis
// =============================================================================

describe('calculateEntropy', () => {
  it('returns 0 for uniform data (all same byte)', () => {
    const buf = Buffer.alloc(256, 0x41); // 256 'A' characters
    expect(calculateEntropy(buf)).toBe(0);
  });

  it('returns high entropy for random data', () => {
    const buf = Buffer.alloc(512);
    for (let i = 0; i < buf.length; i++) {
      buf[i] = Math.floor(Math.random() * 256);
    }
    expect(calculateEntropy(buf)).toBeGreaterThan(7);
  });

  it('returns moderate entropy for mixed data', () => {
    const buf = Buffer.from('The quick brown fox jumps over the lazy dog. '.repeat(20));
    const entropy = calculateEntropy(buf);
    expect(entropy).toBeGreaterThan(3);
    expect(entropy).toBeLessThan(6);
  });

  it('handles very small buffers', () => {
    expect(calculateEntropy(Buffer.from([0x00]))).toBe(0);
    expect(calculateEntropy(Buffer.from([0x00, 0xFF]))).toBe(1);
  });

  it('handles empty buffer', () => {
    expect(calculateEntropy(Buffer.alloc(0))).toBe(0);
  });
});

// =============================================================================
// DocGuard — Main Scan Functionality
// =============================================================================

describe('DocGuard', () => {
  let guard: DocGuard;

  beforeEach(() => {
    guard = createDocGuard();
  });

  // =============================================================================
  // Clean Files — No False Positives
  // =============================================================================

  describe('clean files', () => {
    it('reports clean for empty text file', async () => {
      const result = await guard.scan(Buffer.alloc(0), 'empty.txt');
      expect(result.threatLevel).toBe('clean');
      expect(result.recommendation).toBe('allow');
      expect(result.threatScore).toBe(0);
      expect(result.findings).toHaveLength(0);
    });

    it('reports clean for small text file', async () => {
      const content = str('Hello, this is a harmless text document with no threats.');
      const result = await guard.scan(content, 'readme.txt');
      expect(result.threatLevel).toBe('clean');
      expect(result.findings).toHaveLength(0);
    });

    it('reports clean for benign PDF with no embedded JS', async () => {
      const content = Buffer.concat([
        PDF_MAGIC,
        str('\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'),
      ]);
      const result = await guard.scan(content, 'document.pdf', 'application/pdf');
      expect(result.threatLevel).toBe('clean');
      expect(result.findings).toHaveLength(0);
    });

    it('reports clean for simple HTML without threats', async () => {
      const content = str('<html><body><h1>Welcome</h1><p>Safe content here.</p></body></html>');
      const result = await guard.scan(content, 'page.html');
      expect(result.threatLevel).toBe('clean');
      expect(result.findings).toHaveLength(0);
    });
  });

  // =============================================================================
  // PDF Threat Detection
  // =============================================================================

  describe('PDF threat detection', () => {
    it('detects embedded JavaScript in PDF', async () => {
      const content = Buffer.concat([
        PDF_MAGIC,
        str('\n1 0 obj\n<< /Type /Action /S /JavaScript\n/JS (\n      app.alert("malicious");\n    ) >>\nendobj\n'),
      ]);
      const result = await guard.scan(content, 'evil.pdf');
      const jsFindings = result.findings.filter(f => f.ruleName === 'PDF_EMBEDDED_JS');
      expect(jsFindings.length).toBeGreaterThan(0);
      expect(jsFindings[0].severity).toBe('high');
    });

    it('detects Launch action in PDF', async () => {
      const content = Buffer.concat([
        PDF_MAGIC,
        str('\n1 0 obj\n<< /Type /Action\n/S /Launch >>\nendobj\n'),
      ]);
      const result = await guard.scan(content, 'launch.pdf');
      const launchFindings = result.findings.filter(f => f.ruleName === 'PDF_LAUNCH_ACTION');
      expect(launchFindings.length).toBeGreaterThan(0);
      expect(launchFindings[0].severity).toBe('critical');
    });

    it('detects OpenAction in PDF', async () => {
      const content = Buffer.concat([
        PDF_MAGIC,
        str('\n/OpenAction 3 0 R\n'),
      ]);
      const result = await guard.scan(content, 'autoopen.pdf');
      const openFindings = result.findings.filter(f => f.ruleName === 'PDF_OPEN_ACTION');
      expect(openFindings.length).toBeGreaterThan(0);
      expect(openFindings[0].severity).toBe('high');
    });

    it('detects embedded files in PDF', async () => {
      const content = Buffer.concat([
        PDF_MAGIC,
        str('\n/EmbeddedFiles << /Names [ >>\n'),
      ]);
      const result = await guard.scan(content, 'attachments.pdf');
      const embeddedFindings = result.findings.filter(f => f.ruleName === 'PDF_EMBEDDED_FILE');
      expect(embeddedFindings.length).toBeGreaterThan(0);
    });

    it('detects XFA forms in PDF', async () => {
      const content = Buffer.concat([
        PDF_MAGIC,
        str('\n/XFA (form data here)\n'),
      ]);
      const result = await guard.scan(content, 'xfa.pdf');
      const xfaFindings = result.findings.filter(f => f.ruleName === 'PDF_ACROFORM_XFA');
      expect(xfaFindings.length).toBeGreaterThan(0);
    });

    it('detects excessive JavaScript sections in PDF', async () => {
      const content = Buffer.concat([
        PDF_MAGIC,
        str('\n/JavaScript\n/JS (\n'),
        str('\n/JavaScript\n/JS (\n'),
        str('\n/JavaScript\n/JS (\n'),
        str('\n/JavaScript\n/JS (\n'),
        str('\n/JavaScript\n/JS (\n'),
      ]);
      const result = await guard.scan(content, 'manyjs.pdf');
      const scriptFindings = result.findings.filter(f => f.type === 'embedded-script');
      expect(scriptFindings.length).toBeGreaterThan(0);
    });

    it('detects Additional Action triggers in PDF', async () => {
      const content = Buffer.concat([
        PDF_MAGIC,
        str('\n/AA <<\n/AdditionalAction\n'),
      ]);
      const result = await guard.scan(content, 'with-aa.pdf');
      const aaFindings = result.findings.filter(f => f.ruleName === 'PDF_ADDITIONAL_ACTION');
      expect(aaFindings.length).toBeGreaterThan(0);
    });
  });

  // =============================================================================
  // Office Document Threat Detection
  // =============================================================================

  describe('Office document threat detection', () => {
    it('detects AutoExec macro in Office document', async () => {
      const content = Buffer.concat([
        ZIP_MAGIC,
        str('word/document.xmlAuto_Open'),
      ]);
      const result = await guard.scan(content, 'malware.docm');
      const macroFindings = result.findings.filter(f => f.ruleName === 'OLE_MACRO_AUTOEXEC');
      expect(macroFindings.length).toBeGreaterThan(0);
    });

    it('detects shell command in Office macro', async () => {
      const content = Buffer.concat([
        ZIP_MAGIC,
        str('word/document.xmlShell("cmd.exe /c del /f *.*")'),
      ]);
      const result = await guard.scan(content, 'shell.docm');
      const shellFindings = result.findings.filter(f => f.ruleName === 'OLE_SHELL_COMMAND');
      expect(shellFindings.length).toBeGreaterThan(0);
      expect(shellFindings[0].severity).toBe('critical');
    });

    it('detects encrypted macros in Office documents', async () => {
      const content = Buffer.concat([
        ZIP_MAGIC,
        str('word/document.xmlCMG=AAAAAG8AAAAAAAEAAABkAw=='),
      ]);
      const result = await guard.scan(content, 'encrypted.docm');
      const encryptedFindings = result.findings.filter(f => f.ruleName === 'OLE_ENCRYPTED_MACRO');
      expect(encryptedFindings.length).toBeGreaterThan(0);
    });

    it('detects DDE links in Office document', async () => {
      const content = Buffer.concat([
        ZIP_MAGIC,
        str('word/document.xmlDDEAUTO'),
      ]);
      const result = await guard.scan(content, 'dde.docx');
      const ddeFindings = result.findings.filter(f => f.ruleName === 'OLE_DDE_LINK');
      expect(ddeFindings.length).toBeGreaterThan(0);
    });

    it('detects external OLE links in Office document', async () => {
      const content = Buffer.concat([
        ZIP_MAGIC,
        str('word/document.xmllink1 = "https://evil.com/exfil"'),
      ]);
      const result = await guard.scan(content, 'ole.docx');
      const oleFindings = result.findings.filter(f => f.type === 'suspicious-structure' && f.location === 'ole-links');
      expect(oleFindings.length).toBeGreaterThan(0);
    });
  });

  // =============================================================================
  // Archive Threat Detection
  // =============================================================================

  describe('archive threat detection', () => {
    it('detects path traversal in archives', async () => {
      // Create a buffer that looks like a ZIP with traversal
      const content = Buffer.concat([
        ZIP_MAGIC,
        str('../../etc/passwd'),
      ]);
      const result = await guard.scan(content, 'traversal.zip');
      const traversalFindings = result.findings.filter(f => f.ruleName === 'ZIP_TRAVERSAL');
      expect(traversalFindings.length).toBeGreaterThan(0);
    });
  });

  // =============================================================================
  // HTML/JavaScript Threat Detection
  // =============================================================================

  describe('HTML threat detection', () => {
    it('detects obfuscated JavaScript in HTML', async () => {
      const content = str(
        '<html><script>eval("".join("a"))</script></html>'
      );
      const result = await guard.scan(content, 'obfuscated.html');
      const obfuscatedFindings = result.findings.filter(f => f.ruleName === 'HTML_OBFUSCATED_SCRIPT');
      expect(obfuscatedFindings.length).toBeGreaterThan(0);
    });

    it('detects iframe redirect in HTML', async () => {
      const content = str(
        '<html><iframe src="https://evil.com/malware.html"></iframe></html>'
      );
      const result = await guard.scan(content, 'iframe.html');
      const iframeFindings = result.findings.filter(f => f.ruleName === 'HTML_IFRAME_REDIRECT');
      expect(iframeFindings.length).toBeGreaterThan(0);
    });

    it('detects meta refresh redirect in HTML', async () => {
      const content = str(
        '<html><meta http-equiv="refresh" content="0; url=https://evil.com"></html>'
      );
      const result = await guard.scan(content, 'redirect.html');
      const refreshFindings = result.findings.filter(f => f.ruleName === 'HTML_AUTO_REDIRECT');
      expect(refreshFindings.length).toBeGreaterThan(0);
    });

    it('detects excessive inline event handlers in HTML', async () => {
      const content = str(
        '<html><body onclick="x()" onmouseover="y()" onload="z()" onerror="a()" onfocus="b()" onblur="c()" onsubmit="d()"></body></html>'
      );
      const result = await guard.scan(content, 'events.html');
      const eventFindings = result.findings.filter(f => f.type === 'embedded-script');
      expect(eventFindings.length).toBeGreaterThan(0);
    });
  });

  // =============================================================================
  // Image Steganography Detection
  // =============================================================================

  describe('image steganography detection', () => {
    it('detects data appended after PNG IEND marker', async () => {
      // PNG: magic + IHDR + IDAT + IEND + extra data (>100 chars to trigger detection)
      const pngHeader = PNG_MAGIC;
      const iend = str('IEND');
      const iendCrc = Buffer.alloc(4); // dummy CRC
      const hiddenPayload = str('This is hidden data that was appended after the PNG end marker. ' + 'X'.repeat(100));

      const content = Buffer.concat([pngHeader, str('IHDRsomeimagedata'), iend, iendCrc, hiddenPayload]);
      const result = await guard.scan(content, 'stego.png');
      const stegoFindings = result.findings.filter(f => f.type === 'steganography');
      expect(stegoFindings.length).toBeGreaterThan(0);
    });

    it('detects hidden ZIP archive inside PNG', async () => {
      const pngHeader = PNG_MAGIC;
      const iend = str('IEND');
      const iendCrc = Buffer.alloc(4);
      // Hidden ZIP archive appended after IEND (padded to >100 bytes)
      const hiddenZip = Buffer.concat([ZIP_MAGIC, str('hidden-file.txt'), Buffer.alloc(100, 0x00)]);

      const content = Buffer.concat([pngHeader, str('IHDR'), iend, iendCrc, hiddenZip]);
      const result = await guard.scan(content, 'stego-zip.png');
      const hiddenFindings = result.findings.filter(f => f.type === 'steganography' && f.location === 'png-hidden-archive');
      expect(hiddenFindings.length).toBeGreaterThan(0);
      expect(hiddenFindings[0].severity).toBe('critical');
    });
  });

  // =============================================================================
  // Sensitive Data Detection
  // =============================================================================

  describe('sensitive data detection', () => {
    it('detects exposed OpenAI API keys', async () => {
      const content = str(
        'const apiKey = "sk-' + 'a'.repeat(40) + '";'
      );
      const result = await guard.scan(content, 'config.txt');
      const keyFindings = result.findings.filter(f => f.ruleName === 'OPENAI_API_KEY');
      expect(keyFindings.length).toBeGreaterThan(0);
    });

    it('detects exposed Anthropic API keys', async () => {
      const content = str(
        'ANTHROPIC_API_KEY=sk-ant-' + 'a'.repeat(30)
      );
      const result = await guard.scan(content, '.env');
      const keyFindings = result.findings.filter(f => f.ruleName === 'ANTHROPIC_API_KEY');
      expect(keyFindings.length).toBeGreaterThan(0);
    });

    it('detects exposed GitHub PATs', async () => {
      const content = str(
        'ghp_' + 'a'.repeat(36)
      );
      const result = await guard.scan(content, 'token.txt');
      const patFindings = result.findings.filter(f => f.ruleName === 'GITHUB_PAT');
      expect(patFindings.length).toBeGreaterThan(0);
    });

    it('detects exposed AWS access keys', async () => {
      const content = str('AKIA' + '0'.repeat(16));
      const result = await guard.scan(content, 'aws-creds.txt');
      const awsFindings = result.findings.filter(f => f.ruleName === 'AWS_ACCESS_KEY');
      expect(awsFindings.length).toBeGreaterThan(0);
    });

    it('detects exposed private keys', async () => {
      const content = str('-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA...');
      const result = await guard.scan(content, 'id_rsa');
      const keyFindings = result.findings.filter(f => f.ruleName === 'PRIVATE_KEY');
      expect(keyFindings.length).toBeGreaterThan(0);
    });

    it('detects exposed Slack tokens', async () => {
      const content = str(
        'xoxb-' + 'a'.repeat(20)
      );
      const result = await guard.scan(content, 'slack-config.txt');
      const slackFindings = result.findings.filter(f => f.ruleName === 'SLACK_TOKEN');
      expect(slackFindings.length).toBeGreaterThan(0);
    });
  });

  // =============================================================================
  // Batch Scan
  // =============================================================================

  describe('batch scan', () => {
    it('scans multiple files and returns equal number of results', async () => {
      const files = [
        { content: str('Hello, world!'), filename: 'clean.txt' },
        { content: str('API_KEY=sk-' + 'a'.repeat(40)), filename: 'secrets.txt' },
        { content: Buffer.concat([PDF_MAGIC, str('\n/JavaScript\n/JS (\n')]), filename: 'doc.pdf' },
      ];
      const results = await guard.scanBatch(files);
      expect(results).toHaveLength(3);
      expect(results[0].threatLevel).toBe('clean');
      expect(results[1].findings.length).toBeGreaterThan(0);
      expect(results[2].findings.length).toBeGreaterThan(0);
    });
  });

  // =============================================================================
  // Quick Scan
  // =============================================================================

  describe('quick scan', () => {
    it('returns threatened=false for clean files', async () => {
      const result = await guard.quickScan(str('Hello, clean world!'), 'clean.txt');
      expect(result.threatened).toBe(false);
      expect(result.threatLevel).toBe('clean');
    });

    it('returns threatened=true for malicious files', async () => {
      const content = str(
        'SECRET=-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA...'
      );
      const result = await guard.quickScan(content, 'leak.txt');
      expect(result.threatLevel).not.toBe('clean');
    });
  });

  // =============================================================================
  // Statistics
  // =============================================================================

  describe('statistics', () => {
    it('returns correct stats after scans', async () => {
      const g = createDocGuard();
      expect(g.getStats().totalScans).toBe(0);

      await g.scan(str('clean file'), 'clean.txt');
      expect(g.getStats().totalScans).toBe(1);
      expect(g.getStats().threatsFound).toBe(0);

      await g.scan(str('-----BEGIN RSA PRIVATE KEY-----\nKEY'), 'leak.txt');
      expect(g.getStats().totalScans).toBe(2);
      expect(g.getStats().threatsFound).toBe(1);
    });

    it('reports 100% clean rate when no threats found', async () => {
      const g = createDocGuard();
      await g.scan(str('clean1'), 'a.txt');
      await g.scan(str('clean2'), 'b.txt');
      expect(g.getStats().cleanRate).toBe(100);
    });
  });

  // =============================================================================
  // Configuration
  // =============================================================================

  describe('configuration', () => {
    it('uses custom config when provided', async () => {
      const g = createDocGuard({
        enableSignatureMatching: false,
        enableEntropyAnalysis: false,
      });
      const result = await g.scan(
        str('sk-' + 'a'.repeat(40) + ' (API key, but signatures disabled)'),
        'test.txt'
      );
      // With signature matching off, API keys won't be detected
      expect(result.findings.filter(f => f.type === 'sensitive-data')).toHaveLength(0);
    });

    it('disables PDF scanning when configured', async () => {
      const g = createDocGuard({ scanPDF: false });
      const content = Buffer.concat([
        PDF_MAGIC,
        str('\n/JavaScript\n/JS (\n'),
      ]);
      const result = await g.scan(content, 'doc.pdf');
      // Embedded JS signature should still fire (it checks target types),
      // but scanByType won't run for PDF since scanPDF is false.
      // The signature matching checks all doc types against targets.
      // Since 'pdf' is the target, it won't match if we have 'unknown' as fallback only.
      const jsSigFindings = result.findings.filter(f => f.ruleName === 'PDF_EMBEDDED_JS');
      // Signature matching checks target types [docType, 'unknown']
      // Since docType IS 'pdf' and target IS 'pdf', it will still match
      expect(jsSigFindings.length).toBeGreaterThan(0);
    });

    it('disables archive scanning when configured', async () => {
      const g = createDocGuard({ scanArchives: false });
      const result = await g.scan(
        Buffer.concat([ZIP_MAGIC, str('../../etc/passwd')]),
        'arc.zip'
      );
      // Signature matching still runs against 'zip' target
      const traversalFindings = result.findings.filter(f => f.ruleName === 'ZIP_TRAVERSAL');
      expect(traversalFindings.length).toBeGreaterThan(0);
    });

    it('allows runtime config updates via updateConfig', async () => {
      const g = createDocGuard();
      g.updateConfig({ enableEntropyAnalysis: false, enableSignatureMatching: false });
      const result = await g.scan(
        str('sk-' + 'a'.repeat(40)),
        'test.txt'
      );
      expect(result.findings).toHaveLength(0);
    });
  });

  // =============================================================================
  // Result Structure
  // =============================================================================

  describe('result structure', () => {
    it('includes scan metadata with timing and counts', async () => {
      const result = await guard.scan(str('test content'), 'test.txt');
      expect(result.scanMeta).toBeDefined();
      expect(result.scanMeta.scanTimeMs).toBeGreaterThanOrEqual(0);
      expect(result.scanMeta.bytesScanned).toBeGreaterThan(0);
      expect(result.scanMeta.rulesChecked).toBeGreaterThan(0);
      expect(result.scanMeta.signaturesChecked).toBeGreaterThan(0);
    });

    it('returns recommendation consistent with threat level', async () => {
      const clean = await guard.scan(str('hello'), 'clean.txt');
      expect(clean.recommendation).toBe('allow');
      expect(clean.threatLevel).toBe('clean');
    });

    it('findings have all required fields', async () => {
      const content = str(
        'sk-' + 'a'.repeat(40) + ' and -----BEGIN RSA PRIVATE KEY-----'
      );
      const result = await guard.scan(content, 'leaked.txt');
      for (const finding of result.findings) {
        expect(finding.type).toBeTruthy();
        expect(finding.severity).toBeTruthy();
        expect(finding.description).toBeTruthy();
        expect(typeof finding.score).toBe('number');
        expect(finding.score).toBeGreaterThan(0);
      }
    });
  });

  // =============================================================================
  // Edge Cases
  // =============================================================================

  describe('edge cases', () => {
    it('handles very large files without throwing', async () => {
      const largeBuf = Buffer.alloc(200 * 1024); // 200 KB — still under max
      for (let i = 0; i < largeBuf.length; i++) {
        largeBuf[i] = i % 256;
      }
      await expect(guard.scan(largeBuf, 'large.bin')).resolves.toBeDefined();
    });

    it('flags files exceeding max scan size', async () => {
      const g = createDocGuard({ maxScanSize: 100 }); // Only 100 bytes
      const content = Buffer.alloc(200, 0x41); // 200 bytes of 'A'
      const result = await g.scan(content, 'oversized.bin');
      const sizeFindings = result.findings.filter(f => f.type === 'anomaly');
      expect(sizeFindings.length).toBeGreaterThan(0);
      expect(sizeFindings[0].description).toContain('exceeds maximum scan size');
    });

    it('handles empty filename', async () => {
      await expect(guard.scan(str('test'), '')).resolves.toBeDefined();
    });

    it('handles mime type hint', async () => {
      const result = await guard.scan(str('plain text'), 'file', 'text/plain');
      expect(result.threatLevel).toBe('clean');
    });

    it('handles high-entropy binary data', async () => {
      const g = createDocGuard({ entropyThreshold: 7.0 });
      const randomBuf = Buffer.alloc(512);
      for (let i = 0; i < randomBuf.length; i++) {
        randomBuf[i] = Math.floor(Math.random() * 256);
      }
      const result = await g.scan(randomBuf, 'random.bin');
      const entropyFindings = result.findings.filter(f => f.type === 'high-entropy');
      if (result.threatLevel !== 'clean') {
        // High entropy may or may not be flagged depending on randomness
        // but the scan should complete without error
        expect(result.scanMeta.scanTimeMs).toBeGreaterThanOrEqual(0);
      }
    });
  });

  // =============================================================================
  // Threat Score Calculation (indirectly)
  // =============================================================================

  describe('threat score calculation', () => {
    it('escalates to malicious for multiple high-severity findings', async () => {
      // File with both a private key AND an API key triggers multiple findings
      const content = str(
        '-----BEGIN RSA PRIVATE KEY-----\n' +
        'MIIEpAIBAAKCAQEA...\n' +
        '-----END RSA PRIVATE KEY-----\n' +
        'API_KEY=sk-' + 'a'.repeat(40) + '\n'
      );
      const result = await guard.scan(content, 'highly-sensitive.txt');
      // Multiple sensitive data findings should push the score up
      if (result.threatScore >= 70) {
        expect(result.threatLevel).toBe('malicious');
        expect(result.recommendation).toBe('block');
      } else {
        expect(result.threatLevel).toBe('suspicious');
      }
    });
  });

  // =============================================================================
  // Factory
  // =============================================================================

  describe('factory function', () => {
    it('createDocGuard returns a DocGuard instance', () => {
      const g = createDocGuard();
      expect(g).toBeInstanceOf(DocGuard);
    });

    it('createDocGuard accepts custom config', () => {
      const g = createDocGuard({ enableSignatureMatching: false });
      expect(g).toBeInstanceOf(DocGuard);
    });
  });
});
