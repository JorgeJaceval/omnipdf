import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, FilePlus2, Link2, Save, Trash2 } from 'lucide-react';
import { formatBidirectionalLink } from '@omnipdf/shared';
import type { Annotation, Document, Note } from '@omnipdf/shared';
import { PdfCanvasViewer } from './PdfCanvasViewer';
import { SafeMarkdown } from './SafeMarkdown';

export interface NotesTabProps {
  document: Document;
  fileUrl: string;
  currentPage: number;
  onChangePage: (page: number) => void;
  annotations: Annotation[];
  notes: Note[];
  backlinks: Note[];
  onCreateNote: (input: { documentId: string; title: string; markdown: string }) => Promise<Note>;
  onUpdateNote: (noteId: string, input: { title?: string; markdown?: string }) => Promise<Note>;
  onDeleteNote: (noteId: string) => Promise<void>;
  onNavigatePdf: (documentId: string, page: number) => void;
}

export function NotesTab({
  document: doc,
  fileUrl,
  currentPage,
  onChangePage,
  annotations,
  notes,
  backlinks,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
  onNavigatePdf,
}: NotesTabProps) {
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [title, setTitle] = useState(`Notas — ${doc.title}`);
  const [markdown, setMarkdown] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const first = notes[0];
    if (first && (!selectedNoteId || !notes.some((n) => n.id === selectedNoteId))) {
      setSelectedNoteId(first.id);
      setTitle(first.title);
      setMarkdown(first.markdown);
    } else if (!first && selectedNoteId) {
      setSelectedNoteId(null);
      setTitle(`Notas — ${doc.title}`);
      setMarkdown('');
    }
  }, [notes, selectedNoteId, doc.title]);

  const handleSelectNote = (note: Note) => {
    setSelectedNoteId(note.id);
    setTitle(note.title);
    setMarkdown(note.markdown);
  };

  const handleNewNote = () => {
    setSelectedNoteId(null);
    setTitle(`Nota sobre ${doc.title}`);
    setMarkdown('');
  };

  const handleInsertPdfLink = () => {
    const token = formatBidirectionalLink(doc.id, currentPage);
    setMarkdown((prev) => (prev.length === 0 ? token : `${prev}\n${token}`));
  };

  const handleSave = async () => {
    const cleanTitle = title.trim() || `Nota — ${doc.title}`;
    setSaving(true);
    try {
      if (selectedNoteId) {
        const updated = await onUpdateNote(selectedNoteId, { title: cleanTitle, markdown });
        setSelectedNoteId(updated.id);
      } else {
        const created = await onCreateNote({
          documentId: doc.id,
          title: cleanTitle,
          markdown,
        });
        setSelectedNoteId(created.id);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (noteId: string) => {
    await onDeleteNote(noteId);
    if (selectedNoteId === noteId) {
      setSelectedNoteId(null);
      setTitle(`Notas — ${doc.title}`);
      setMarkdown('');
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      {/* Left split: Compact PDF Viewer */}
      <div className="space-y-2.5 xl:col-span-5">
        <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2">
          <span className="text-xs font-semibold text-slate-200">Visor PDF de referencia</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Página anterior en notas"
              disabled={currentPage <= 1}
              onClick={() => onChangePage(Math.max(1, currentPage - 1))}
              className="rounded-md bg-slate-800 p-1 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="text-xs font-medium text-indigo-300">
              p.{currentPage} / {doc.pageCount}
            </span>
            <button
              type="button"
              aria-label="Página siguiente en notas"
              disabled={currentPage >= doc.pageCount}
              onClick={() => onChangePage(Math.min(doc.pageCount, currentPage + 1))}
              className="rounded-md bg-slate-800 p-1 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <PdfCanvasViewer
          fileUrl={fileUrl}
          pageNumber={currentPage}
          totalPages={doc.pageCount}
          zoom={Math.min(doc.zoom, 1.1)}
          theme={doc.readerTheme}
          protectImages={doc.protectImages}
          annotations={annotations}
          readOnly
          compact
        />
      </div>

      {/* Right split: Markdown Editor + Live Safe Preview + Backlinks */}
      <div className="space-y-4 xl:col-span-7">
        {/* Notes selector strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/80 p-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {notes.map((n) => (
              <div
                key={n.id}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs ${
                  selectedNoteId === n.id
                    ? 'border-indigo-500 bg-indigo-500/20 text-white'
                    : 'border-slate-700 bg-slate-950 text-slate-300'
                }`}
              >
                <button type="button" onClick={() => handleSelectNote(n)}>
                  {n.title}
                </button>
                <button
                  type="button"
                  aria-label={`Eliminar nota ${n.title}`}
                  onClick={() => void handleDelete(n.id)}
                  className="text-slate-500 hover:text-rose-300"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={handleNewNote}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <FilePlus2 className="h-3.5 w-3.5 text-indigo-400" />
            <span>Nueva nota</span>
          </button>
        </div>

        {/* Editor & Preview */}
        <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              aria-label="Título de la nota"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Título de la nota..."
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm font-medium text-white focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="button"
              data-testid="insert-pdf-link-btn"
              onClick={handleInsertPdfLink}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/50 bg-indigo-500/15 px-3 py-1.5 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/30"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Insertar enlace a página actual (p.{currentPage})</span>
            </button>
            <button
              type="button"
              data-testid="save-note-btn"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? 'Guardando...' : 'Guardar nota'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-slate-400 uppercase">
                Editor Markdown
              </span>
              <textarea
                data-testid="note-markdown-input"
                rows={12}
                value={markdown}
                onChange={(e) => setMarkdown(e.target.value)}
                placeholder="Escribe tus notas en Markdown. Usa [[pdf:id#p=2]] para enlazar páginas..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-slate-400 uppercase">
                Vista previa segura (React)
              </span>
              <div
                data-testid="note-markdown-preview"
                className="min-h-[246px] rounded-lg border border-slate-800 bg-slate-950/70 p-3"
              >
                {markdown.trim().length === 0 ? (
                  <p className="text-xs text-slate-500">
                    La vista previa aparecerá aquí con chips interactivos para enlaces
                    bidireccionales.
                  </p>
                ) : (
                  <SafeMarkdown markdown={markdown} onNavigatePdf={onNavigatePdf} />
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Backlinks Panel */}
        <section
          aria-label="Panel de Backlinks"
          data-testid="backlinks-panel"
          className="space-y-2 rounded-xl border border-slate-800 bg-slate-900/80 p-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">
              Backlinks a este documento ({backlinks.length})
            </h3>
            <span className="text-[11px] text-slate-400">Notas que referencian «{doc.title}»</span>
          </div>

          {backlinks.length === 0 ? (
            <p className="text-xs text-slate-500">
              Ninguna nota enlaza todavía a este documento mediante{' '}
              <code className="text-slate-300">[[pdf:{doc.id}#p=1]]</code>.
            </p>
          ) : (
            <div className="space-y-2">
              {backlinks.map((bl) => (
                <div
                  key={bl.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 p-2.5"
                >
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => handleSelectNote(bl)}
                      className="text-xs font-semibold text-indigo-300 hover:underline"
                    >
                      {bl.title}
                    </button>
                    <div className="flex flex-wrap gap-1">
                      {bl.links
                        .filter((l) => l.documentId === doc.id)
                        .map((link, idx) => (
                          <button
                            key={`${bl.id}-${idx}`}
                            type="button"
                            onClick={() => onNavigatePdf(link.documentId, link.page ?? 1)}
                            className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[11px] text-indigo-200 hover:bg-indigo-500/35"
                          >
                            Ir a p.{link.page ?? 1}
                          </button>
                        ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
