import { useState } from 'react';
import type { ChangeEvent, DragEvent, FormEvent } from 'react';
import {
  Archive,
  BookOpen,
  Bot,
  FileText,
  Folder,
  FolderPlus,
  ImagePlus,
  Plus,
  Search,
  Star,
  Tag as TagIcon,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ANNOTATION_COLORS, OMNIPDF_APP_NAME, OMNIPDF_VERSION } from '@omnipdf/shared';
import type { Collection, Document, SearchResult, Tag, Workspace } from '@omnipdf/shared';
import { SafeSearchSnippet } from './SafeMarkdown';

export interface LibrarySidebarProps {
  workspaces: Workspace[];
  activeWorkspaceId: string;
  onSelectWorkspace: (id: string) => void;
  onCreateWorkspace: (name: string) => Promise<void>;
  onDeleteWorkspace: (id: string) => Promise<void>;
  collections: Collection[];
  selectedCollectionId: string | undefined;
  onSelectCollection: (id: string | undefined) => void;
  onCreateCollection: (name: string) => Promise<void>;
  onDeleteCollection: (id: string) => Promise<void>;
  tags: Tag[];
  selectedTagId: string | undefined;
  onSelectTag: (id: string | undefined) => void;
  onCreateTag: (name: string, color: string) => Promise<void>;
  onDeleteTag: (id: string) => Promise<void>;
  filterFavorite: boolean;
  onToggleFavoriteFilter: () => void;
  filterArchived: boolean;
  onToggleArchivedFilter: () => void;
  ftsQuery: string;
  onFtsQueryChange: (q: string) => void;
  ftsResults: SearchResult[];
  ftsLoading: boolean;
  documents: Document[];
  activeDocumentId: string | undefined;
  onSelectDocument: (id: string) => void;
  onUploadPdf: (file: File) => Promise<void>;
  uploading: boolean;
  onToggleDocFavorite: (doc: Document) => Promise<void>;
  onToggleDocArchive: (doc: Document) => Promise<void>;
  onDeleteDocument: (doc: Document) => Promise<void>;
  onQuickImagesToPdf: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  onOpenChatGpt?: () => void;
}

export function LibrarySidebar({
  workspaces,
  activeWorkspaceId,
  onSelectWorkspace,
  onCreateWorkspace,
  onDeleteWorkspace,
  collections,
  selectedCollectionId,
  onSelectCollection,
  onCreateCollection,
  onDeleteCollection,
  tags,
  selectedTagId,
  onSelectTag,
  onCreateTag,
  onDeleteTag,
  filterFavorite,
  onToggleFavoriteFilter,
  filterArchived,
  onToggleArchivedFilter,
  ftsQuery,
  onFtsQueryChange,
  ftsResults,
  ftsLoading,
  documents,
  activeDocumentId,
  onSelectDocument,
  onUploadPdf,
  uploading,
  onToggleDocFavorite,
  onToggleDocArchive,
  onDeleteDocument,
  onQuickImagesToPdf,
  mobileOpen = false,
  onCloseMobile,
  onOpenChatGpt,
}: LibrarySidebarProps) {
  const [showNewWorkspace, setShowNewWorkspace] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [showNewCollection, setShowNewCollection] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [showNewTag, setShowNewTag] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState<string>(ANNOTATION_COLORS[0]);
  const [isDragging, setIsDragging] = useState(false);

  const handleWorkspaceSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newWorkspaceName.trim();
    if (!trimmed) {
      return;
    }
    await onCreateWorkspace(trimmed);
    setNewWorkspaceName('');
    setShowNewWorkspace(false);
  };

  const handleCollectionSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newCollectionName.trim();
    if (!trimmed) {
      return;
    }
    await onCreateCollection(trimmed);
    setNewCollectionName('');
    setShowNewCollection(false);
  };

  const handleTagSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newTagName.trim();
    if (!trimmed) {
      return;
    }
    await onCreateTag(trimmed, newTagColor);
    setNewTagName('');
    setShowNewTag(false);
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await onUploadPdf(file);
    }
    e.target.value = '';
  };

  const handleDragOver = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = async (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await onUploadPdf(file);
    }
  };

  return (
    <aside
      data-testid="library-sidebar"
      className={`${
        mobileOpen ? 'fixed inset-y-0 left-0 z-40 flex w-[86vw] max-w-xs shadow-2xl' : 'hidden'
      } shrink-0 flex-col border-r border-slate-800 bg-slate-900/95 lg:static lg:z-auto lg:flex lg:w-80 lg:shadow-none`}
    >
      {/* Brand header */}
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
            <BookOpen className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-white">{OMNIPDF_APP_NAME}</h1>
            <p className="text-[11px] text-slate-400">v{OMNIPDF_VERSION} · Biblioteca PDF</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onQuickImagesToPdf}
            title="Convertir imágenes PNG/JPG en PDF"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-xs font-medium text-slate-200 transition hover:border-indigo-500/60 hover:bg-slate-700"
          >
            <ImagePlus className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
            <span>Img → PDF</span>
          </button>
          {onCloseMobile && (
            <button
              type="button"
              aria-label="Cerrar biblioteca"
              onClick={onCloseMobile}
              className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 hover:text-white lg:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {onOpenChatGpt && (
        <div className="border-b border-slate-800/80 px-3.5 py-2 lg:hidden">
          <button
            type="button"
            onClick={() => {
              onCloseMobile?.();
              onOpenChatGpt();
            }}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
          >
            <Bot className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Conectar ChatGPT</span>
          </button>
        </div>
      )}

      <div className="flex-1 space-y-4 overflow-y-auto p-3.5">
        {/* Workspace Selector */}
        <section aria-label="Espacios de trabajo" className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Workspace
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Nuevo workspace"
                onClick={() => setShowNewWorkspace((v) => !v)}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              {workspaces.length > 1 && activeWorkspaceId && (
                <button
                  type="button"
                  aria-label="Eliminar workspace actual"
                  onClick={() => void onDeleteWorkspace(activeWorkspaceId)}
                  className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <select
            aria-label="Seleccionar workspace"
            value={activeWorkspaceId}
            onChange={(e) => onSelectWorkspace(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
          >
            {workspaces.map((ws) => (
              <option key={ws.id} value={ws.id}>
                {ws.name}
              </option>
            ))}
          </select>

          {showNewWorkspace && (
            <form onSubmit={(e) => void handleWorkspaceSubmit(e)} className="flex gap-1.5">
              <input
                type="text"
                value={newWorkspaceName}
                onChange={(e) => setNewWorkspaceName(e.target.value)}
                placeholder="Nombre del workspace"
                className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500"
              >
                Crear
              </button>
            </form>
          )}
        </section>

        {/* PDF Upload Dropzone */}
        <section aria-label="Subir PDF">
          <label
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={(e) => void handleDrop(e)}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-3 py-3 text-center transition ${
              isDragging
                ? 'border-indigo-400 bg-indigo-500/15 text-indigo-200'
                : 'border-slate-700 bg-slate-950/60 text-slate-300 hover:border-indigo-500/70 hover:bg-slate-950'
            }`}
          >
            <Upload className="mb-1 h-4 w-4 text-indigo-400" aria-hidden="true" />
            <span className="text-xs font-medium">
              {uploading ? 'Subiendo PDF...' : 'Subir o arrastrar PDF aquí'}
            </span>
            <span className="text-[11px] text-slate-500">Hasta 50 MB · indexado en FTS5</span>
            <input
              type="file"
              accept="application/pdf,.pdf"
              data-testid="pdf-upload-input"
              onChange={(e) => void handleFileChange(e)}
              disabled={uploading}
              className="sr-only"
            />
          </label>
        </section>

        {/* Full-Text Search FTS5 */}
        <section aria-label="Búsqueda full-text" className="space-y-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              data-testid="fts-search-input"
              value={ftsQuery}
              onChange={(e) => onFtsQueryChange(e.target.value)}
              placeholder="Buscar texto dentro de PDFs (FTS5)..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pr-7 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            {ftsQuery && (
              <button
                type="button"
                aria-label="Limpiar búsqueda"
                onClick={() => onFtsQueryChange('')}
                className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {ftsQuery.trim().length > 0 && (
            <div
              data-testid="fts-search-results"
              className="space-y-1.5 rounded-lg border border-indigo-500/30 bg-slate-950/90 p-2"
            >
              <div className="flex items-center justify-between text-[11px] text-indigo-300">
                <span className="font-semibold">Resultados FTS5</span>
                <span>{ftsLoading ? 'Buscando...' : `${ftsResults.length} coincidencia(s)`}</span>
              </div>
              {!ftsLoading && ftsResults.length === 0 && (
                <p className="text-xs text-slate-500">Sin coincidencias para «{ftsQuery}».</p>
              )}
              {ftsResults.map((res) => (
                <button
                  key={res.documentId}
                  type="button"
                  onClick={() => onSelectDocument(res.documentId)}
                  className="block w-full rounded-md border border-slate-800 bg-slate-900/90 p-2 text-left transition hover:border-indigo-500/60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-medium text-white">{res.title}</span>
                    <span className="shrink-0 text-[10px] text-slate-400">
                      {res.pageCount} pág.
                    </span>
                  </div>
                  <div className="mt-1 line-clamp-2">
                    <SafeSearchSnippet snippet={res.snippet} />
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Quick Filters */}
        <section aria-label="Filtros rápidos" className="flex gap-1.5">
          <button
            type="button"
            onClick={() => {
              if (filterFavorite) onToggleFavoriteFilter();
              if (filterArchived) onToggleArchivedFilter();
              onSelectCollection(undefined);
              onSelectTag(undefined);
            }}
            className={`flex-1 rounded-lg px-2 py-1 text-xs font-medium transition ${
              !filterFavorite && !filterArchived && !selectedCollectionId && !selectedTagId
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Todos
          </button>
          <button
            type="button"
            onClick={onToggleFavoriteFilter}
            className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition ${
              filterFavorite
                ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/50'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Star className="h-3 w-3" />
            <span>Favoritos</span>
          </button>
          <button
            type="button"
            onClick={onToggleArchivedFilter}
            className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition ${
              filterArchived
                ? 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/50'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Archive className="h-3 w-3" />
            <span>Archivo</span>
          </button>
        </section>

        {/* Collections */}
        <section aria-label="Colecciones" className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Colecciones
            </span>
            <button
              type="button"
              aria-label="Nueva colección"
              onClick={() => setShowNewCollection((v) => !v)}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </div>

          {showNewCollection && (
            <form onSubmit={(e) => void handleCollectionSubmit(e)} className="flex gap-1.5">
              <input
                type="text"
                value={newCollectionName}
                onChange={(e) => setNewCollectionName(e.target.value)}
                placeholder="Nombre de colección"
                className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500"
              >
                Añadir
              </button>
            </form>
          )}

          <div className="space-y-1">
            {collections.length === 0 ? (
              <p className="text-xs text-slate-500">Sin colecciones en este workspace.</p>
            ) : (
              collections.map((col) => {
                const active = selectedCollectionId === col.id;
                return (
                  <div
                    key={col.id}
                    className={`group flex items-center justify-between rounded-lg px-2 py-1 text-xs ${
                      active
                        ? 'bg-indigo-600/25 text-indigo-200 ring-1 ring-indigo-500/40'
                        : 'text-slate-300 hover:bg-slate-800/80'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectCollection(active ? undefined : col.id)}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                    >
                      <Folder className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                      <span className="truncate">{col.name}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Eliminar colección ${col.name}`}
                      onClick={() => void onDeleteCollection(col.id)}
                      className="rounded p-0.5 text-slate-500 opacity-70 hover:text-rose-300 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Tags */}
        <section aria-label="Etiquetas" className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Etiquetas
            </span>
            <button
              type="button"
              aria-label="Nueva etiqueta"
              onClick={() => setShowNewTag((v) => !v)}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <TagIcon className="h-3.5 w-3.5" />
            </button>
          </div>

          {showNewTag && (
            <form
              onSubmit={(e) => void handleTagSubmit(e)}
              className="space-y-1.5 rounded-lg bg-slate-950 p-2"
            >
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  placeholder="Nombre de etiqueta"
                  className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500"
                >
                  Crear
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                {ANNOTATION_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Color ${color}`}
                    onClick={() => setNewTagColor(color)}
                    style={{ backgroundColor: color }}
                    className={`h-4 w-4 rounded-full border ${
                      newTagColor === color
                        ? 'scale-110 border-white ring-2 ring-indigo-400'
                        : 'border-slate-700'
                    }`}
                  />
                ))}
              </div>
            </form>
          )}

          <div className="flex flex-wrap gap-1.5">
            {tags.length === 0 ? (
              <p className="text-xs text-slate-500">Sin etiquetas todavía.</p>
            ) : (
              tags.map((tag) => {
                const active = selectedTagId === tag.id;
                return (
                  <div
                    key={tag.id}
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${
                      active
                        ? 'border-indigo-400 bg-indigo-500/25 text-white'
                        : 'border-slate-700 bg-slate-950 text-slate-300'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectTag(active ? undefined : tag.id)}
                      className="inline-flex items-center gap-1"
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: tag.color }}
                      />
                      <span>{tag.name}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Eliminar etiqueta ${tag.name}`}
                      onClick={() => void onDeleteTag(tag.id)}
                      className="text-slate-500 hover:text-rose-300"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Documents List */}
        <section aria-label="Documentos" className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Documentos ({documents.length})
            </span>
          </div>

          {documents.length === 0 ? (
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-center text-xs text-slate-500">
              No hay documentos con los filtros actuales.
            </div>
          ) : (
            <ul className="space-y-1.5">
              {documents.map((doc) => {
                const isSelected = doc.id === activeDocumentId;
                const progressPct = Math.round(
                  (Math.min(doc.currentPage, doc.pageCount) / Math.max(1, doc.pageCount)) * 100,
                );
                return (
                  <li
                    key={doc.id}
                    data-testid={`document-item-${doc.id}`}
                    className={`rounded-xl border p-2.5 transition ${
                      isSelected
                        ? 'border-indigo-500/70 bg-indigo-500/15 shadow-sm'
                        : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectDocument(doc.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-1.5">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                          <span className="truncate text-xs font-semibold text-white">
                            {doc.title}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
                          <span>
                            Pág. {doc.currentPage}/{doc.pageCount}
                          </span>
                          <span>·</span>
                          <span>{progressPct}%</span>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          aria-label={doc.favorite ? 'Quitar de favoritos' : 'Marcar favorito'}
                          onClick={() => void onToggleDocFavorite(doc)}
                          className={`rounded p-1 transition ${
                            doc.favorite
                              ? 'text-amber-400 hover:bg-amber-500/15'
                              : 'text-slate-500 hover:bg-slate-800 hover:text-slate-200'
                          }`}
                        >
                          <Star className={`h-3.5 w-3.5 ${doc.favorite ? 'fill-amber-400' : ''}`} />
                        </button>
                        <button
                          type="button"
                          aria-label={doc.archived ? 'Desarchivar documento' : 'Archivar documento'}
                          onClick={() => void onToggleDocArchive(doc)}
                          className={`rounded p-1 transition ${
                            doc.archived
                              ? 'text-sky-400 hover:bg-sky-500/15'
                              : 'text-slate-500 hover:bg-slate-800 hover:text-slate-200'
                          }`}
                        >
                          <Archive className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Eliminar ${doc.title}`}
                          onClick={() => void onDeleteDocument(doc)}
                          className="rounded p-1 text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Reading progress bar */}
                    <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-indigo-500 transition-all"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>

                    {doc.tags.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {doc.tags.map((t) => (
                          <span
                            key={t.id}
                            className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-300"
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: t.color }}
                            />
                            {t.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </aside>
  );
}
