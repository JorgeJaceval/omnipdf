import { diffLines } from 'diff';
import type { DiffHunk, DiffResult } from '@omnipdf/shared';
import { extractPdfText } from './inspect.js';
import { assertValidPdfBuffer } from './validation.js';

function countLinesInValue(value: string, reportedCount?: number): number {
  if (typeof reportedCount === 'number' && reportedCount >= 0) {
    return reportedCount;
  }
  if (value.length === 0) {
    return 0;
  }
  const normalized = value.endsWith('\n') ? value.slice(0, -1) : value;
  return normalized.length === 0 ? 1 : normalized.split('\n').length;
}

export async function diffPdfs(leftBytes: Uint8Array, rightBytes: Uint8Array): Promise<DiffResult> {
  assertValidPdfBuffer(leftBytes);
  assertValidPdfBuffer(rightBytes);

  const [left, right] = await Promise.all([extractPdfText(leftBytes), extractPdfText(rightBytes)]);

  const leftText = left.fullText.length > 0 ? `${left.fullText}\n` : '';
  const rightText = right.fullText.length > 0 ? `${right.fullText}\n` : '';

  const changes = diffLines(leftText, rightText);
  const hunks: DiffHunk[] = [];
  let addedLines = 0;
  let removedLines = 0;
  let unchangedLines = 0;

  for (const part of changes) {
    if (part.value.length === 0) {
      continue;
    }

    const lineCount = countLinesInValue(part.value, part.count);
    if (part.added) {
      addedLines += lineCount;
      hunks.push({ type: 'added', value: part.value });
    } else if (part.removed) {
      removedLines += lineCount;
      hunks.push({ type: 'removed', value: part.value });
    } else {
      unchangedLines += lineCount;
      hunks.push({ type: 'unchanged', value: part.value });
    }
  }

  return {
    leftPageCount: left.pages.length,
    rightPageCount: right.pages.length,
    addedLines,
    removedLines,
    unchangedLines,
    hunks,
  };
}
