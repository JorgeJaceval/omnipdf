import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createPdfJsMock, sampleDoc1, sampleNote } from '../mocks/fixtures';

vi.mock('pdfjs-dist', () => createPdfJsMock());
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: 'mock-pdf-worker.mjs' }));

import { SafeMarkdown } from '../../src/components/SafeMarkdown';
import { NotesTab } from '../../src/components/NotesTab';

describe('SafeMarkdown — seguridad anti-XSS y enlaces bidireccionales PDF', () => {
  it('bloquea <script>, <img onerror=...> y enlaces javascript:/data:, permitiendo https y [[pdf:...]]', async () => {
    const user = userEvent.setup();
    const onNavigatePdf = vi.fn();

    const adversarialMarkdown = [
      '# Título seguro',
      '<script>window.__pwned = true;</script>',
      '<img src="x" onerror="window.__pwned = true" />',
      'Enlace peligroso: [Haz clic](javascript:alert(1))',
      'Enlace data: [Payload](data:text/html,<script>alert(1)</script>)',
      'Enlace válido: [Documentación](https://example.com/docs)',
      'Salto a PDF: [[pdf:doc1#p=3]]',
    ].join('\n\n');

    const { container } = render(
      <SafeMarkdown markdown={adversarialMarkdown} onNavigatePdf={onNavigatePdf} />,
    );

    // Zero raw HTML injection
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();

    // Only the safe https link should be rendered as an <a> tag
    const anchors = container.querySelectorAll('a');
    expect(anchors).toHaveLength(1);
    expect(anchors[0]).toHaveAttribute('href', 'https://example.com/docs');
    expect(anchors[0]).toHaveAttribute('rel', 'noopener noreferrer');

    // Unsafe links are inert blocked spans
    expect(screen.getAllByTestId('blocked-unsafe-link')).toHaveLength(2);

    // Bidirectional PDF link renders as clickable button and invokes callback
    const pdfChip = screen.getByTestId('pdf-bidirectional-link');
    expect(pdfChip).toHaveAttribute('data-doc-id', 'doc1');
    expect(pdfChip).toHaveAttribute('data-page', '3');

    await user.click(pdfChip);
    expect(onNavigatePdf).toHaveBeenCalledWith('doc1', 3);
  });
});

describe('NotesTab — inserción de enlace bidireccional, guardado y backlinks', () => {
  it('inserta [[pdf:<id>#p=<page>]], guarda nota y permite navegar desde backlinks', async () => {
    const user = userEvent.setup();
    const onCreateNote = vi.fn().mockResolvedValue(sampleNote);
    const onUpdateNote = vi.fn().mockResolvedValue(sampleNote);
    const onNavigatePdf = vi.fn();

    render(
      <NotesTab
        document={sampleDoc1}
        fileUrl="/api/documents/doc-1/file"
        currentPage={2}
        onChangePage={vi.fn()}
        annotations={[]}
        notes={[]}
        backlinks={[sampleNote]}
        onCreateNote={onCreateNote}
        onUpdateNote={onUpdateNote}
        onDeleteNote={vi.fn().mockResolvedValue(undefined)}
        onNavigatePdf={onNavigatePdf}
      />,
    );

    await user.click(screen.getByTestId('insert-pdf-link-btn'));
    const textarea = screen.getByTestId('note-markdown-input');
    expect(textarea).toHaveValue('[[pdf:doc-1#p=2]]');

    await user.click(screen.getByTestId('save-note-btn'));
    expect(onCreateNote).toHaveBeenCalledWith(
      expect.objectContaining({
        documentId: 'doc-1',
        markdown: '[[pdf:doc-1#p=2]]',
      }),
    );

    // Click backlink jump button
    await user.click(screen.getByRole('button', { name: 'Ir a p.3' }));
    expect(onNavigatePdf).toHaveBeenCalledWith('doc-1', 3);
  });
});
