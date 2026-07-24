const EXECUTABLE_EXTENSIONS = new Set([
  'exe','dll','com','scr','msi','msp','cpl','sys','drv','ocx','app','appx','apk','jar','class','elf','bin','run','dmg','pkg','iso','img',
]);
const SCRIPT_EXTENSIONS = new Set([
  'bat','cmd','ps1','psm1','psd1','vbs','vbe','js','jse','wsf','wsh','hta','reg','scf','lnk','chm','xll','sh','bash','zsh','fish','py','pl','rb','php',
]);
const MACRO_EXTENSIONS = new Set(['docm','dotm','xlsm','xltm','xlam','pptm','potm','ppam','ppsm','sldm']);
const ARCHIVE_EXTENSIONS = new Set(['zip','rar','7z','tar','gz','tgz','bz2','xz','cab','arj','ace']);
const LOW_RISK_EXTENSIONS = new Set(['txt','csv','json','xml','md','pdf','png','jpg','jpeg','gif','webp','svg','docx','xlsx','pptx','odt','ods','odp']);
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

function extensionOf(filename = '') {
  const clean = String(filename).normalize('NFKC').replace(/[\u0000-\u001f\u007f]/g, '').trim().toLowerCase();
  const index = clean.lastIndexOf('.');
  return index > -1 && index < clean.length - 1 ? clean.slice(index + 1) : '';
}

function startsWith(bytes, signature) {
  if (bytes.byteLength < signature.length) return false;
  for (let i = 0; i < signature.length; i += 1) if (bytes[i] !== signature[i]) return false;
  return true;
}

function decodePrefix(bytes, max = 1_000_000) {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, Math.min(bytes.byteLength, max)));
}

function addFinding(findings, code, score, detail, severity = 'suspicious') {
  findings.push({ code, score, detail, severity });
}

function contentFamily(bytes) {
  if (startsWith(bytes, [0x4d, 0x5a])) return 'windows-executable';
  if (startsWith(bytes, [0x7f, 0x45, 0x4c, 0x46])) return 'elf-executable';
  if (startsWith(bytes, [0xcf, 0xfa, 0xed, 0xfe]) || startsWith(bytes, [0xfe, 0xed, 0xfa, 0xcf]) || startsWith(bytes, [0xca, 0xfe, 0xba, 0xbe])) return 'mach-o-executable';
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return 'pdf';
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0x50, 0x4b, 0x05, 0x06]) || startsWith(bytes, [0x50, 0x4b, 0x07, 0x08])) return 'zip';
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'ole';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return 'gif';
  if (startsWith(bytes, [0x23, 0x21])) return 'script';
  return 'unknown';
}

export function inspectAttachment({ bytes, filename = 'attachment', contentType = 'application/octet-stream', policy = {} }) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('bytes must be a Uint8Array');
  const findings = [];
  const normalizedName = String(filename).normalize('NFKC');
  const lowerName = normalizedName.toLowerCase();
  const ext = extensionOf(normalizedName);
  const family = contentFamily(bytes);
  const text = decodePrefix(bytes);
  const lowerText = text.toLowerCase();

  if (/\u202e|\u202d|\u2066|\u2067|\u2068|\u2069/.test(normalizedName)) {
    addFinding(findings, 'unicode-direction-override', 90, 'Filename uses bidirectional control characters.', 'malicious');
  }
  if (/\.(pdf|docx?|xlsx?|pptx?|png|jpe?g|gif|txt)\.(exe|scr|com|bat|cmd|js|jse|vbs|vbe|ps1|lnk)$/i.test(lowerName)) {
    addFinding(findings, 'double-extension', 100, 'Filename hides an executable or script behind a document extension.', 'malicious');
  }
  if (text.includes(EICAR)) {
    addFinding(findings, 'eicar-test-signature', 100, 'Standard antivirus test signature detected.', 'malicious');
  }
  if (EXECUTABLE_EXTENSIONS.has(ext) || ['windows-executable','elf-executable','mach-o-executable'].includes(family)) {
    addFinding(findings, 'executable-content', 100, `Executable content detected (${family || ext}).`, 'malicious');
  }
  if (SCRIPT_EXTENSIONS.has(ext) || family === 'script') {
    addFinding(findings, 'active-script', 88, 'Active script attachment detected.', 'suspicious');
  }
  if (MACRO_EXTENSIONS.has(ext)) {
    addFinding(findings, 'macro-enabled-document', policy.quarantineMacroDocuments === false ? 55 : 82, 'Macro-enabled Office document detected.', 'suspicious');
  }
  if (ARCHIVE_EXTENSIONS.has(ext) && policy.quarantineArchives === true) {
    addFinding(findings, 'archive-requires-review', 65, 'Archive quarantined by attachment policy.', 'suspicious');
  }
  if ((family === 'windows-executable' || family === 'elf-executable') && !EXECUTABLE_EXTENSIONS.has(ext)) {
    addFinding(findings, 'extension-content-mismatch', 100, `File content is executable but extension is .${ext || '(none)'}.`, 'malicious');
  }
  if (family === 'pdf') {
    const pdfSignals = ['/javascript','/js','/openaction','/launch','/embeddedfile','/richmedia'];
    const matches = pdfSignals.filter((signal) => lowerText.includes(signal));
    if (matches.length > 0) addFinding(findings, 'active-pdf-content', 74, `PDF contains active features: ${matches.join(', ')}.`, 'suspicious');
  }
  if (family === 'ole') {
    const oleSignals = ['vba','autoopen','document_open','workbook_open','powershell','wscript.shell','createobject'];
    const matches = oleSignals.filter((signal) => lowerText.includes(signal));
    if (matches.length > 0) addFinding(findings, 'office-macro-signals', 86, `Legacy Office file contains macro indicators: ${matches.join(', ')}.`, 'suspicious');
  }
  if (['html','htm','svg'].includes(ext) || /text\/html|image\/svg\+xml/i.test(contentType)) {
    const activeSignals = ['<script','javascript:','onerror=','onload=','eval(','atob(','powershell','wscript.shell'];
    const matches = activeSignals.filter((signal) => lowerText.includes(signal));
    if (matches.length > 0) addFinding(findings, 'active-web-content', 72, `Active web content detected: ${matches.join(', ')}.`, 'suspicious');
  }
  if (/application\/(x-msdownload|x-dosexec|x-executable)|application\/vnd\.microsoft\.portable-executable/i.test(contentType)) {
    addFinding(findings, 'executable-mime-type', 100, `Executable MIME type: ${contentType}.`, 'malicious');
  }
  if (bytes.byteLength === 0) addFinding(findings, 'empty-attachment', 35, 'Attachment is empty.', 'suspicious');

  const threatScore = Math.min(100, findings.reduce((max, finding) => Math.max(max, finding.score), 0));
  const malicious = findings.some((finding) => finding.severity === 'malicious' || finding.score >= 95);
  const suspicious = findings.length > 0;
  const verdict = malicious ? 'malicious' : suspicious ? 'suspicious' : 'clean';
  const confidence = malicious ? 0.99 : suspicious ? 0.9 : LOW_RISK_EXTENSIONS.has(ext) ? 0.72 : 0.6;

  return {
    verdict,
    threatScore,
    confidence,
    family,
    extension: ext,
    findings,
    reasons: findings.map((finding) => finding.code),
    coverage: 'heuristic',
  };
}

export function combineVerdicts(results) {
  const valid = results.filter(Boolean);
  const order = { malicious: 4, suspicious: 3, error: 2, clean: 1, unscanned: 0 };
  const verdict = valid.reduce((best, result) => (order[result.verdict] > order[best] ? result.verdict : best), 'unscanned');
  const threatScore = valid.reduce((max, result) => Math.max(max, Number(result.threatScore ?? 0)), 0);
  const reasons = [...new Set(valid.flatMap((result) => result.reasons ?? []))];
  const signatures = [...new Set(valid.flatMap((result) => result.signatures ?? []))];
  return { verdict, threatScore, reasons, signatures, sources: valid.map((result) => result.source ?? result.coverage ?? 'unknown') };
}
