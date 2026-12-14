export const OMNIPDF_APP_NAME = 'OmniPDF';
export const OMNIPDF_VERSION = '1.0.0';

export const MAX_PDF_BYTES = 50 * 1024 * 1024;
export const MAX_PAGES_LIMIT = 5000;

export const READER_THEMES = ['light', 'sepia', 'dark', 'inverted'] as const;
export const ANNOTATION_TYPES = [
  'highlight',
  'sticky',
  'area',
  'freehand',
  'text',
  'signature',
] as const;
export const ANNOTATION_COLORS = ['#fef08a', '#bbf7d0', '#bfdbfe', '#fbcfe8', '#fed7aa'] as const;
