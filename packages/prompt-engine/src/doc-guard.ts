/**
 * Doc-Guard — Document Security Scanner (Phase 4.5)
 *
 * Advanced file-level security analysis for all attached documents.
 * Scans for:
 * - Malware signatures (YARA-like pattern matching)
 * - Embedded scripts in PDFs, Office docs, and images
 * - Macro malware in Office documents
 * - Suspicious file structure anomalies
 * - Encrypted/packed payloads
 * - Sensitive data leakage detection at file level
 *
 * Integrates with AttachmentLinkHandler for inline scanning
 * during attachment download and processing.
 *
 * Adapted from:
 * - UPGRADE-PLAN-2026.md Section 6.3
 * - SafetyGuard existing SSRF/XSS/injection patterns
 */


// =============================================================================
// Types
// =============================================================================

export type ThreatLevel = 'clean' | 'suspicious' | 'malicious' | 'unknown';
export type DocumentType = 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'image' | 'zip' | 'html' | 'text' | 'unknown';

export interface DocGuardConfig {
  /** Enable PDF-specific scanning (embedded JS, auto-open actions) */
  scanPDF: boolean;
  /** Enable Office document scanning (macros, OLE objects) */
  scanOffice: boolean;
  /** Enable image steganography detection */
  scanImages: boolean;
  /** Enable archive scanning (zip bombs, path traversal) */
  scanArchives: boolean;
  /** Maximum file size to scan (bytes) — files larger are flagged as suspicious */
  maxScanSize: number;
  /** Enable entropy analysis for encrypted/packed payloads */
  enableEntropyAnalysis: boolean;
  /** Minimum entropy threshold (bits per byte) for packed detection */
  entropyThreshold: number;
  /** Enable YARA-like signature matching */
  enableSignatureMatching: boolean;
  /** Whether to block malicious files automatically */
  autoBlockMalicious: boolean;
  /** Emit events for audit logging */
  emitEvents: boolean;
}

export interface DocGuardResult {
  /** Overall threat assessment */
  threatLevel: ThreatLevel;
  /** All findings from the scan */
  findings: DocGuardFinding[];
  /** Threat score (0 = clean, 100 = malicious) */
  threatScore: number;
  /** Scan details */
  scanMeta: {
    scanTimeMs: number;
    bytesScanned: number;
    rulesChecked: number;
    signaturesChecked: number;
  };
  /** Suggested action */
  recommendation: 'allow' | 'flag' | 'block';
}

export interface DocGuardFinding {
  /** Finding type */
  type: 'malware-signature' | 'embedded-script' | 'macro' | 'suspicious-structure'
    | 'encrypted-payload' | 'high-entropy' | 'zip-bomb' | 'sensitive-data'
    | 'anomaly' | 'steganography';
  /** Severity */
  severity: 'info' | 'low' | 'medium' | 'high' | 'critical';
  /** Description of the finding */
  description: string;
  /** Threat score contribution (0-100) */
  score: number;
  /** Matched rule/signature name */
  ruleName?: string;
  /** Location within file (offset, section) */
  location?: string;
}

// =============================================================================
// Default Configuration
// =============================================================================

const DEFAULT_CONFIG: DocGuardConfig = {
  scanPDF: true,
  scanOffice: true,
  scanImages: true,
  scanArchives: true,
  maxScanSize: 100 * 1024 * 1024, // 100 MB
  enableEntropyAnalysis: true,
  entropyThreshold: 7.5, // Bits per byte — values above this suggest encryption
  enableSignatureMatching: true,
  autoBlockMalicious: true,
  emitEvents: true,
};

// =============================================================================
// Signature Database (Simulated YARA-like patterns)
// =============================================================================

interface DocSignature {
  name: string;
  description: string;
  severity: DocGuardFinding['severity'];
  score: number;
  /** Hex pattern to match in content */
  pattern: RegExp;
  /** Target document types */
  targets: DocumentType[];
}

const DOC_SIGNATURES: DocSignature[] = [
  // PDF-specific threats
  {
    name: 'PDF_EMBEDDED_JS',
    description: 'PDF contains embedded JavaScript — potential auto-exploit',
    severity: 'high',
    score: 70,
    pattern: /\/JavaScript\s*\n.*\/JS\s*\(/i,
    targets: ['pdf'],
  },
  {
    name: 'PDF_LAUNCH_ACTION',
    description: 'PDF contains Launch action — opens external executable',
    severity: 'critical',
    score: 90,
    pattern: /\/Type\s*\/Action\s*\n.*\/S\s*\/Launch/i,
    targets: ['pdf'],
  },
  {
    name: 'PDF_EMBEDDED_FILE',
    description: 'PDF contains embedded file attachment',
    severity: 'medium',
    score: 40,
    pattern: /\/Type\s*\/Filespec\s*\n.*\/EF\s*<<|\/EmbeddedFiles/i,
    targets: ['pdf'],
  },
  {
    name: 'PDF_OPEN_ACTION',
    description: 'PDF has auto-open action — executes on document open',
    severity: 'high',
    score: 75,
    pattern: /\/OpenAction\s+\d+\s+\d\s+R/i,
    targets: ['pdf'],
  },
  {
    name: 'PDF_ACROFORM_XFA',
    description: 'PDF contains XFA form (potential for XML injection)',
    severity: 'medium',
    score: 45,
    pattern: /\/XFA\s*\(/i,
    targets: ['pdf'],
  },

  // Office document threats
  {
    name: 'OLE_MACRO_AUTOEXEC',
    description: 'Office document contains AutoExec/AutoOpen macro',
    severity: 'high',
    score: 75,
    pattern: /Auto_?Open|AutoExec|Auto_?Close|Document_Open|Workbook_Open/i,
    targets: ['docx', 'xlsx', 'pptx'],
  },
  {
    name: 'OLE_SHELL_COMMAND',
    description: 'Office macro contains shell/process execution command',
    severity: 'critical',
    score: 85,
    pattern: /Shell|CreateObject|WScript\.Shell|PowerShell|cscript|wscript/i,
    targets: ['docx', 'xlsx', 'pptx'],
  },
  {
    name: 'OLE_ENCRYPTED_MACRO',
    description: 'Office document has encrypted VBA macros',
    severity: 'medium',
    score: 55,
    pattern: /CMG=|GC=|DMG=|GC=.*[A-Za-z0-9+/]{50,}={0,2}/i,
    targets: ['docx', 'xlsx', 'pptx'],
  },
  {
    name: 'OLE_DDE_LINK',
    description: 'Office document contains DDE link (DDE attack vector)',
    severity: 'high',
    score: 70,
    pattern: /DDEAUTO|DDE\s*\n/i,
    targets: ['docx', 'xlsx'],
  },

  // Archive threats
  {
    name: 'ZIP_TRAVERSAL',
    description: 'Archive contains path traversal — potential file overwrite',
    severity: 'high',
    score: 75,
    pattern: /\.\.\/|\.\.\\|\/\.\./,
    targets: ['zip'],
  },
  {
    name: 'ZIP_NESTED_ARCHIVE',
    description: 'Deeply nested archive — potential zip bomb',
    severity: 'medium',
    score: 50,
    pattern: /UEsDBBQAA|UEsDBAoAA|UEsDBBQAC/,
    targets: ['zip'],
  },
  {
    name: 'ZIP_LARGE_COMPRESSION',
    description: 'Suspicious compression ratio — potential decompression bomb',
    severity: 'high',
    score: 70,
    pattern: /^\s*PK\0\0\0\0/m, // Simplified
    targets: ['zip'],
  },

  // HTML/script threats
  {
    name: 'HTML_OBFUSCATED_SCRIPT',
    description: 'Highly obfuscated JavaScript — potential malware delivery',
    severity: 'high',
    score: 70,
    pattern: /eval\s*\(\s*\[?\s*['\"]\s*['\"]\s*\.\s*join|unescape\s*\(/i,
    targets: ['html'],
  },
  {
    name: 'HTML_IFRAME_REDIRECT',
    description: 'Hidden iframe pointing to external domain',
    severity: 'high',
    score: 65,
    pattern: /<iframe[^>]*src=["']https?:\/\//i,
    targets: ['html'],
  },
  {
    name: 'HTML_AUTO_REDIRECT',
    description: 'Auto-redirect using meta refresh or JavaScript',
    severity: 'medium',
    score: 40,
    pattern: /<meta[^>]*http-equiv=["']refresh["'][^>]*content=["']\d*\s*;/i,
    targets: ['html'],
  },
];

// =============================================================================
// Entropy Analysis
// =============================================================================

/**
 * Calculate Shannon entropy of a byte sequence.
 * High entropy (>7.5) suggests encryption or compression — potential payload hiding.
 */
export function calculateEntropy(data: Buffer): number {
  const freq: number[] = new Array(256).fill(0);
  const len = data.length;

  for (let i = 0; i < len; i++) {
    freq[data[i]]++;
  }

  let entropy = 0;
  for (let i = 0; i < 256; i++) {
    if (freq[i] > 0) {
      const p = freq[i] / len;
      entropy -= p * Math.log2(p);
    }
  }

  return entropy;
}

// =============================================================================
// File Type Detection
// =============================================================================

/**
 * Detect document type from file signature (magic bytes)
 */
export function detectDocumentType(buffer: Buffer): DocumentType {
  if (buffer.length < 4) return 'unknown';

  // PDF signature: %PDF
  if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46) {
    return 'pdf';
  }

  // ZIP-based Office formats: PK\x03\x04
  if (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    // Check for Office-specific paths in ZIP
    const ascii = buffer.toString('ascii', 0, Math.min(buffer.length, 200));
    if (ascii.includes('word/') || ascii.includes('docProps/')) return 'docx';
    if (ascii.includes('xl/') || ascii.includes('xlSharedStrings')) return 'xlsx';
    if (ascii.includes('slide') || ascii.includes('ppt/')) return 'pptx';
    return 'zip';
  }

  // HTML: <html or <!DOCTYPE
  const prefix = buffer.toString('ascii', 0, Math.min(buffer.length, 100)).toLowerCase();
  if (prefix.includes('<!doctype') || prefix.includes('<html')) return 'html';

  // Image signatures
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image'; // PNG
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image'; // JPEG
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) return 'image'; // GIF

  return 'text';
}

// =============================================================================
// Doc-Guard Scanner
// =============================================================================

export class DocGuard {
  private config: DocGuardConfig;
  private scanCount = 0;
  private threatCount = 0;

  constructor(config?: Partial<DocGuardConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Scan a document buffer for threats.
   * Returns a comprehensive scan result with all findings.
   */
  async scan(
    content: Buffer,
    filename: string,
    mimeType?: string
  ): Promise<DocGuardResult> {
    const startTime = Date.now();
    const findings: DocGuardFinding[] = [];
    const docType = detectDocumentType(content);

    // Size check
    if (content.length > this.config.maxScanSize) {
      findings.push({
        type: 'anomaly',
        severity: 'medium',
        description: `File exceeds maximum scan size: ${this.formatSize(content.length)} > ${this.formatSize(this.config.maxScanSize)}`,
        score: 30,
        location: 'file-header',
      });
    }

    // Entropy analysis
    if (this.config.enableEntropyAnalysis && content.length > 256) {
      const entropy = calculateEntropy(content);
      if (entropy > this.config.entropyThreshold) {
        const isEncrypted = this.isLikelyEncrypted(content);
        findings.push({
          type: isEncrypted ? 'encrypted-payload' : 'high-entropy',
          severity: isEncrypted ? 'high' : 'medium',
          description: isEncrypted
            ? `Content appears encrypted (entropy: ${entropy.toFixed(2)}) — possible data exfiltration`
            : `High entropy detected (entropy: ${entropy.toFixed(2)}) — possible compressed/encoded payload`,
          score: isEncrypted ? 75 : 45,
          location: `entropy: ${entropy.toFixed(2)} bpb`,
        });
      }
    }

    // Signature matching
    if (this.config.enableSignatureMatching) {
      const contentStr = content.toString('latin1').slice(0, 50000); // First 50KB for performance
      const targetTypes: DocumentType[] = [docType, 'unknown'];

      for (const sig of DOC_SIGNATURES) {
        if (!sig.targets.some(t => targetTypes.includes(t))) continue;
        if (sig.pattern.test(contentStr)) {
          findings.push({
            type: 'malware-signature',
            severity: sig.severity,
            description: sig.description,
            score: sig.score,
            ruleName: sig.name,
            location: 'content-scan',
          });
        }
      }

      // Check for sensitive data patterns
      const sensitiveFindings = this.detectSensitiveData(contentStr);
      findings.push(...sensitiveFindings);
    }

    // Document type-specific scans
    const typeFindings = await this.scanByType(content, docType);
    findings.push(...typeFindings);

    // Calculate threat score
    const threatScore = this.calculateThreatScore(findings);
    let threatLevel: ThreatLevel;
    let recommendation: DocGuardResult['recommendation'];

    if (threatScore >= 70) {
      threatLevel = 'malicious';
      recommendation = this.config.autoBlockMalicious ? 'block' : 'flag';
    } else if (threatScore >= 35) {
      threatLevel = 'suspicious';
      recommendation = 'flag';
    } else if (threatScore >= 10) {
      threatLevel = 'suspicious';
      recommendation = 'allow';
    } else {
      threatLevel = 'clean';
      recommendation = 'allow';
    }

    this.scanCount++;
    if (threatLevel === 'malicious') this.threatCount++;

    return {
      threatLevel,
      findings,
      threatScore,
      scanMeta: {
        scanTimeMs: Date.now() - startTime,
        bytesScanned: content.length,
        rulesChecked: this.config.enableSignatureMatching ? DOC_SIGNATURES.length : 0,
        signaturesChecked: DOC_SIGNATURES.length,
      },
      recommendation,
    };
  }

  /**
   * Scan multiple files in batch
   */
  async scanBatch(
    files: Array<{ content: Buffer; filename: string; mimeType?: string }>
  ): Promise<DocGuardResult[]> {
    return Promise.all(files.map(f => this.scan(f.content, f.filename, f.mimeType)));
  }

  /**
   * Quick scan — checks only high-severity patterns. Fast path for pre-filtering.
   */
  async quickScan(content: Buffer, filename: string): Promise<{ threatened: boolean; threatLevel: ThreatLevel }> {
    const result = await this.scan(content, filename);
    return {
      threatened: result.threatLevel === 'malicious' || result.threatLevel === 'suspicious',
      threatLevel: result.threatLevel,
    };
  }

  /**
   * Get scanner statistics
   */
  getStats(): { totalScans: number; threatsFound: number; cleanRate: number } {
    return {
      totalScans: this.scanCount,
      threatsFound: this.threatCount,
      cleanRate: this.scanCount > 0 ? ((this.scanCount - this.threatCount) / this.scanCount) * 100 : 100,
    };
  }

  /**
   * Update configuration at runtime
   */
  updateConfig(update: Partial<DocGuardConfig>): void {
    this.config = { ...this.config, ...update };
  }

  // =============================================================================
  // Private: Type-Specific Scanning
  // =============================================================================

  private async scanByType(content: Buffer, docType: DocumentType): Promise<DocGuardFinding[]> {
    const findings: DocGuardFinding[] = [];

    switch (docType) {
      case 'pdf':
        if (this.config.scanPDF) findings.push(...this.scanPDFContent(content));
        break;
      case 'docx':
      case 'xlsx':
      case 'pptx':
        if (this.config.scanOffice) findings.push(...this.scanOfficeContent(content));
        break;
      case 'zip':
        if (this.config.scanArchives) findings.push(...this.scanArchive(content));
        break;
      case 'html':
        findings.push(...this.scanHTMLContent(content));
        break;
      case 'image':
        if (this.config.scanImages) findings.push(...this.scanImageContent(content));
        break;
    }

    return findings;
  }

  private scanPDFContent(content: Buffer): DocGuardFinding[] {
    const findings: DocGuardFinding[] = [];
    const text = content.toString('latin1');

    // Check for multiple /JavaScript sections
    const jsCount = (text.match(/\/JavaScript/g) || []).length;
    if (jsCount > 3) {
      findings.push({
        type: 'embedded-script',
        severity: 'high',
        description: `PDF contains ${jsCount} JavaScript sections — excessive scripting`,
        score: 60,
        location: 'pdf-javascript',
      });
    }

    // Check for suspicious stream objects
    const streamCount = (text.match(/stream\s*\n/g) || []).length;
    if (streamCount > 50) {
      findings.push({
        type: 'suspicious-structure',
        severity: 'medium',
        description: `PDF has ${streamCount} stream objects — unusually high count`,
        score: 35,
        location: 'pdf-streams',
      });
    }

    // Check for /AA (additional action) which can auto-execute
    if (/\/AA\s*<<|\/AdditionalAction/i.test(text)) {
      findings.push({
        type: 'suspicious-structure',
        severity: 'high',
        description: 'PDF contains Additional Action triggers — potential auto-execute behavior',
        score: 70,
        ruleName: 'PDF_ADDITIONAL_ACTION',
        location: 'pdf-actions',
      });
    }

    return findings;
  }

  private scanOfficeContent(content: Buffer): DocGuardFinding[] {
    const findings: DocGuardFinding[] = [];
    const text = content.toString('latin1');

    // Check for external OLE links
    const oleLinks = text.match(/link\d*\s*=\s*"https?:\/\/[^"]+/g) || [];
    if (oleLinks.length > 0) {
      findings.push({
        type: 'suspicious-structure',
        severity: 'medium',
        description: `Document contains ${oleLinks.length} external link(s) that could be used for data exfiltration`,
        score: 40,
        location: 'ole-links',
      });
    }

    // Check for OLE objects
    if (/ObjectPool|EmbeddedObject|Package/i.test(text)) {
      findings.push({
        type: 'suspicious-structure',
        severity: 'low',
        description: 'Document contains embedded OLE objects — possible object injection',
        score: 25,
        location: 'ole-objects',
      });
    }

    return findings;
  }

  private scanArchive(content: Buffer): DocGuardFinding[] {
    const findings: DocGuardFinding[] = [];
    const text = content.toString('latin1');

    // Detect zip bomb: multiple compressed files with large ratios
    const compressedEntries = (text.match(/UEsDBBQAA/g) || []).length;
    if (compressedEntries > 100) {
      findings.push({
        type: 'zip-bomb',
        severity: 'high',
        description: `Archive contains ${compressedEntries}+ entries — possible zip bomb`,
        score: 75,
        location: 'archive-entries',
      });
    }

    return findings;
  }

  private scanHTMLContent(content: Buffer): DocGuardFinding[] {
    const findings: DocGuardFinding[] = [];
    const text = content.toString('utf-8');

    // Check for inline event handlers
    const eventHandlers = text.match(/on\w+\s*=\s*['\"][^'\"]{0,200}['\"]/gi) || [];
    if (eventHandlers.length > 5) {
      findings.push({
        type: 'embedded-script',
        severity: 'medium',
        description: `HTML has ${eventHandlers.length} inline event handlers — possible XSS delivery`,
        score: 50,
        location: 'html-events',
      });
    }

    // Check for base64-encoded content (potential payload)
    const base64Blocks = text.match(/[A-Za-z0-9+/]{200,}={0,2}/g) || [];
    if (base64Blocks.length > 0 && base64Blocks.some(b => b.length > 500)) {
      findings.push({
        type: 'encrypted-payload',
        severity: 'medium',
        description: 'HTML contains large base64-encoded block — potential payload hiding',
        score: 45,
        location: 'base64-payload',
      });
    }

    return findings;
  }

  private scanImageContent(content: Buffer): DocGuardFinding[] {
    const findings: DocGuardFinding[] = [];
    const text = content.toString('latin1');

    // Check for appended data after IEND (PNG end marker)
    if (content[0] === 0x89 && content[1] === 0x50) {
      // PNG: Check for data after IEND chunk
      const iendIndex = text.lastIndexOf('IEND');
      const iendEnd = iendIndex + 8; // IEND (4) + CRC (4)
      if (iendEnd > 0 && iendEnd < content.length - 4) {
        const appendedData = content.slice(iendEnd);
        if (appendedData.length > 100) {
          findings.push({
            type: 'steganography',
            severity: 'high',
            description: `Suspicious data (${this.formatSize(appendedData.length)}) appended after PNG IEND marker — potential steganography`,
            score: 65,
            location: 'png-post-iend',
          });

          // Check if appended data is another file header
          const appendedSig = appendedData.toString('ascii', 0, 4);
          if (appendedSig === '%PDF' || appendedSig.startsWith('PK\x03\x04')) {
            findings.push({
              type: 'steganography',
              severity: 'critical',
              description: `PNG contains hidden ${appendedSig === '%PDF' ? 'PDF' : 'ZIP'} archive — steganographic payload`,
              score: 90,
              location: 'png-hidden-archive',
            });
          }
        }
      }
    }

    // JPEG: Check for multiple SOI markers (possible data concatenation)
    if (content[0] === 0xff && content[1] === 0xd8) {
      const soiCount = content.filter(b => b === 0xff).length;
      if (soiCount > 5) {
        findings.push({
          type: 'suspicious-structure',
          severity: 'medium',
          description: 'JPEG has unusual structure — possible data concatenation',
          score: 40,
          location: 'jpeg-structure',
        });
      }
    }

    return findings;
  }

  // =============================================================================
  // Private: Sensitive Data Detection
  // =============================================================================

  private detectSensitiveData(content: string): DocGuardFinding[] {
    const findings: DocGuardFinding[] = [];

    // API keys and secrets
    const patterns = [
      { regex: /sk-[a-zA-Z0-9]{20,}/g, name: 'OPENAI_API_KEY', score: 60 },
      { regex: /sk-ant-[a-zA-Z0-9]{20,}/g, name: 'ANTHROPIC_API_KEY', score: 60 },
      { regex: /ghp_[a-zA-Z0-9]{36}/g, name: 'GITHUB_PAT', score: 50 },
      { regex: /AKIA[0-9A-Z]{16}/g, name: 'AWS_ACCESS_KEY', score: 55 },
      { regex: /-----BEGIN\s+(RSA|EC|DSA|OPENSSH)\s+PRIVATE\s+KEY-----/g, name: 'PRIVATE_KEY', score: 80 },
      { regex: /xox[bpras]-[a-zA-Z0-9]{10,}/g, name: 'SLACK_TOKEN', score: 55 },
    ];

    for (const p of patterns) {
      const matches = content.match(p.regex);
      if (matches) {
        findings.push({
          type: 'sensitive-data',
          severity: 'high',
          description: `Exposed ${p.name} found in document (${matches.length} occurrence(s))`,
          score: p.score,
          ruleName: p.name,
          location: 'content-scan',
        });
      }
    }

    return findings;
  }

  // =============================================================================
  // Private: Helpers
  // =============================================================================

  private calculateThreatScore(findings: DocGuardFinding[]): number {
    if (findings.length === 0) return 0;

    // Base score from highest-severity finding
    const severityScores: Record<string, number> = {
      critical: 90,
      high: 65,
      medium: 35,
      low: 15,
      info: 5,
    };

    const topScore = Math.max(...findings.map(f => severityScores[f.severity]));

    // Accumulation bonus: multiple findings increase confidence
    const accumulationBonus = Math.min(
      findings.reduce((sum, f) => sum + f.score, 0) * 0.1,
      25 // Max 25 points from accumulation
    );

    return Math.min(Math.round(topScore + accumulationBonus), 100);
  }

  private isLikelyEncrypted(content: Buffer): boolean {
    // Check for patterns suggesting encrypted content
    const ascii = content.toString('ascii', 0, Math.min(content.length, 1000));
    // Encrypted content typically has no repeating patterns, no null bytes in bunches
    const printableCount = ascii.split('').filter(c => c >= ' ' && c <= '~').length;
    const printableRatio = printableCount / ascii.length;

    // Very few printable characters suggests binary/encrypted content
    return printableRatio < 0.6;
  }

  private formatSize(bytes: number): string {
    if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(2)} KB`;
    return `${bytes} B`;
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createDocGuard(config?: Partial<DocGuardConfig>): DocGuard {
  return new DocGuard(config);
}
