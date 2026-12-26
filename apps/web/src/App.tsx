import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  Check,
  Download,
  Layers,
  Menu,
  MoreHorizontal,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Share2,
  Smartphone,
  Tag as TagIcon,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import type {
  Annotation,
  Collection,
  CreateAnnotationInput,
  CreateShareLinkInput,
  Document,
  DocumentVersion,
  Note,
  PageStudioApplyInput,
  ReaderTheme,
  SearchResult,
  ShareLink,
  Tag,
  UpdateAnnotationInput,
  UpdateDocumentInput,
  Workspace,
} from '@omnipdf/shared';
import { getVersionsWithBurnedAnnotations } from '@omnipdf/shared';
import { ApiError, api } from './lib/api';
import { formatBytes, getReaderThemePresentation } from './lib/format';
import { isEditableEventTarget, loadReaderPreferences } from './lib/reader';
import { usePwaInstall } from './lib/pwa';
import { useIsDesktopLayout } from './lib/layout';
import { ChatGptConnectModal } from './components/ChatGptConnectModal';
import { LibrarySidebar } from './components/LibrarySidebar';
import { NotesTab } from './components/NotesTab';
import { PageStudioTab } from './components/PageStudioTab';
import { PublicShareView } from './components/PublicShareView';
import { ReaderTab, type ReadingMode } from './components/ReaderTab';
import { ShareTab } from './components/ShareTab';
import { WorkbenchTab } from './components/WorkbenchTab';

type AppTab = 'reader' | 'notes' | 'studio' | 'workbench' | 'share';

interface ToastState {
  message: string;
  kind: 'success' | 'error';
}

interface InitialReaderQuery {
  docId?: string;
  readingMode: ReadingMode;
  page?: number;
}

function parseInitialReaderQuery(search: string): InitialReaderQuery {
  const params = new URLSearchParams(search);
  const docId = params.get('doc')?.trim() || undefined;
  const readingMode: ReadingMode = params.get('mode') === 'reflow' ? 'reflow' : 'pdf';
  const rawPage = params.get('page');
  const parsedPage = rawPage ? Number.parseInt(rawPage, 10) : Number.NaN;
  const page = Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : undefined;
  return {
    ...(docId !== undefined ? { docId } : {}),
    readingMode,
    ...(page !== undefined ? { page } : {}),
  };
}

function extractShareToken(pathname: string): string | null {
  const match = /^\/share\/([^/]+)\/?$/.exec(pathname);
  if (!match || !match[1]) {
    return null;
  }
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function activeSharesWithoutAnnotations(shares: ShareLink[]): ShareLink[] {
  const now = Date.now();
  return shares.filter(
    (share) =>
      !share.revokedAt &&
      (!share.expiresAt || new Date(share.expiresAt).getTime() > now) &&
      !share.allowAnnotations,
  );
}

const TAB_ITEMS: Array<{ id: AppTab; testId: string; label: string; icon: typeof BookOpen }> = [
  { id: 'reader', testId: 'tab-reader', label: 'Lector cómodo', icon: BookOpen },
  { id: 'notes', testId: 'tab-notes', label: 'Notas bidireccionales', icon: NotebookPen },
  { id: 'studio', testId: 'tab-studio', label: 'Estudio de páginas', icon: Layers },
  { id: 'workbench', testId: 'tab-workbench', label: 'Workbench e historial', icon: Wrench },
  { id: 'share', testId: 'tab-share', label: 'Compartir', icon: Share2 },
];

export function App() {
  const shareToken = extractShareToken(window.location.pathname);
  if (shareToken) {
    return <PublicShareView token={shareToken} />;
  }
  return <OmniPdfWorkspaceApp />;
}

function OmniPdfWorkspaceApp() {
  const [initialQuery] = useState<InitialReaderQuery>(() =>
    parseInitialReaderQuery(window.location.search),
  );
  const [activeTab, setActiveTab] = useState<AppTab>('reader');
  const [preferredReadingMode] = useState<ReadingMode>(initialQuery.readingMode);
  const [highlightImagesSection, setHighlightImagesSection] = useState(false);
  const [chatGptModalOpen, setChatGptModalOpen] = useState(false);
  const [mobileLibraryOpen, setMobileLibraryOpen] = useState(false);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [readerCloseToken, setReaderCloseToken] = useState(0);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const moreToggleRef = useRef<HTMLButtonElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const headerRowRef = useRef<HTMLDivElement | null>(null);
  const headerNavRef = useRef<HTMLElement | null>(null);
  const headerTitleRef = useRef<HTMLDivElement | null>(null);
  const desktopLibraryToggleRef = useRef<HTMLButtonElement | null>(null);
  const mobileLibraryToggleRef = useRef<HTMLButtonElement | null>(null);
  const chatGptOpenerRef = useRef<HTMLElement | null>(null);
  const desktopLayout = useIsDesktopLayout();
  const [compactHeaderTabs, setCompactHeaderTabs] = useState(false);
  const { canPrompt, isInstalled, promptInstall } = usePwaInstall();

  // Library state
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState('');
  const [collections, setCollections] = useState<Collection[]>([]);
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | undefined>(undefined);
  const [tags, setTags] = useState<Tag[]>([]);
  const [selectedTagId, setSelectedTagId] = useState<string | undefined>(undefined);
  const [filterFavorite, setFilterFavorite] = useState(false);
  const [filterArchived, setFilterArchived] = useState(false);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [uploading, setUploading] = useState(false);

  // FTS5 Search state
  const [ftsQuery, setFtsQuery] = useState('');
  const [ftsResults, setFtsResults] = useState<SearchResult[]>([]);
  const [ftsLoading, setFtsLoading] = useState(false);

  // Active document state
  const [activeDocumentId, setActiveDocumentId] = useState<string | undefined>(initialQuery.docId);
  const [activeDocument, setActiveDocument] = useState<Document | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [fileRevision, setFileRevision] = useState(0);
  const [versions, setVersions] = useState<DocumentVersion[]>([]);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [backlinks, setBacklinks] = useState<Note[]>([]);
  const [shares, setShares] = useState<ShareLink[]>([]);

  const pendingPageJumpRef = useRef<{ docId: string; page: number } | null>(
    initialQuery.docId && initialQuery.page
      ? { docId: initialQuery.docId, page: initialQuery.page }
      : null,
  );
  const deepLinkDocIdRef = useRef<string | undefined>(initialQuery.docId);
  const documentsRef = useRef<Document[]>([]);
  const documentLoadRequestRef = useRef(0);
  const documentListRequestRef = useRef(0);
  // Documento en el que el lector cambió de página: la respuesta de detalle en vuelo no debe revertirla.
  const pageNavigatedDocIdRef = useRef<string | null>(null);
  // PATCH por documento: cola de envío y número de la última petición emitida.
  const documentPatchQueueRef = useRef<Map<string, Promise<void>>>(new Map());
  const documentPatchSeqRef = useRef<Map<string, number>>(new Map());
  documentsRef.current = documents;

  const notify = useCallback((message: string, kind: 'success' | 'error' = 'success') => {
    setToast({ message, kind });
  }, []);

  useEffect(() => {
    if (!toast || toast.kind !== 'success') {
      return;
    }
    const timer = window.setTimeout(() => {
      setToast(null);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const skipMenuResetRef = useRef(true);
  useEffect(() => {
    if (skipMenuResetRef.current) {
      skipMenuResetRef.current = false;
      return;
    }
    setMoreMenuOpen(false);
  }, [activeDocumentId, activeTab]);

  useEffect(() => {
    if (!moreMenuOpen) {
      return;
    }
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) {
        return;
      }
      if (moreMenuRef.current?.contains(target) || moreToggleRef.current?.contains(target)) {
        return;
      }
      setMoreMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [moreMenuOpen]);

  useLayoutEffect(() => {
    if (!desktopLayout) {
      setCompactHeaderTabs(false);
      return;
    }

    const row = headerRowRef.current;
    const nav = headerNavRef.current;
    if (!row || !nav) {
      return;
    }

    const TITLE_MIN_PX = 160;
    const TITLE_EXPAND_PX = 168;

    const update = () => {
      const rowWidth = row.clientWidth;
      if (rowWidth <= 0) {
        return;
      }

      const labelsVisible = !nav.querySelector('span.sr-only');
      const toggleWidth = desktopLibraryToggleRef.current?.getBoundingClientRect().width ?? 0;
      const moreWidth = moreToggleRef.current?.getBoundingClientRect().width ?? 0;
      const styles = getComputedStyle(row);
      const gap = Number.parseFloat(styles.columnGap || styles.gap || '8') || 8;
      const visibleCount = Array.from(row.children).filter((child) => {
        const style = getComputedStyle(child);
        return style.display !== 'none' && child.getBoundingClientRect().width > 0;
      }).length;
      let remainingForTitle = headerTitleRef.current?.getBoundingClientRect().width ?? 0;
      if (!labelsVisible) {
        // Font metrics can change while the labels are hidden.
        const probe = nav.cloneNode(true) as HTMLElement;
        probe.setAttribute('aria-hidden', 'true');
        probe.style.cssText =
          'position:fixed;left:0;top:-9999px;width:max-content;visibility:hidden';
        probe.querySelectorAll('span.sr-only').forEach((span) => span.classList.remove('sr-only'));
        row.appendChild(probe);
        try {
          remainingForTitle =
            rowWidth -
            toggleWidth -
            moreWidth -
            probe.getBoundingClientRect().width -
            gap * Math.max(0, visibleCount - 1);
        } finally {
          probe.remove();
        }
      }

      setCompactHeaderTabs((prev) => {
        if (prev) {
          return remainingForTitle < TITLE_EXPAND_PX;
        }
        return remainingForTitle < TITLE_MIN_PX;
      });
    };

    update();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(update);
    observer.observe(row);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [desktopLayout, desktopSidebarOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (chatGptModalOpen) {
          e.preventDefault();
          setChatGptModalOpen(false);
          (chatGptOpenerRef.current ?? moreToggleRef.current)?.focus();
          return;
        }
        if (moreMenuOpen) {
          e.preventDefault();
          setMoreMenuOpen(false);
          moreToggleRef.current?.focus();
          return;
        }
        if (mobileLibraryOpen) {
          e.preventDefault();
          setMobileLibraryOpen(false);
          mobileLibraryToggleRef.current?.focus();
          return;
        }
      }
      if (e.ctrlKey || e.metaKey || e.altKey || isEditableEventTarget(e.target)) {
        return;
      }
      if (e.key.toLowerCase() === 'b' && loadReaderPreferences().keyboardShortcuts) {
        e.preventDefault();
        setDesktopSidebarOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [chatGptModalOpen, moreMenuOpen, mobileLibraryOpen]);

  // Load initial workspaces and tags
  useEffect(() => {
    let cancelled = false;
    Promise.all([api.listWorkspaces(), api.listTags()])
      .then(([wsRes, tagRes]) => {
        if (cancelled) return;
        setWorkspaces(wsRes.workspaces);
        setTags(tagRes.tags);
        if (wsRes.workspaces.length > 0) {
          setActiveWorkspaceId((prev) => prev || wsRes.workspaces[0]?.id || '');
        }
      })
      .catch(() => {
        // Silent fallback on initial load (e.g. offline or empty test environment)
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Load collections when workspace changes
  useEffect(() => {
    let cancelled = false;
    api
      .listCollections(activeWorkspaceId || undefined)
      .then((res) => {
        if (!cancelled) {
          setCollections(res.collections);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCollections([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeWorkspaceId]);

  // Load documents when filters change
  const refreshDocuments = useCallback(async () => {
    const requestId = ++documentListRequestRef.current;
    try {
      const res = await api.listDocuments({
        ...(activeWorkspaceId ? { workspaceId: activeWorkspaceId } : {}),
        ...(selectedCollectionId ? { collectionId: selectedCollectionId } : {}),
        ...(selectedTagId ? { tagId: selectedTagId } : {}),
        ...(filterFavorite ? { favorite: true } : {}),
        ...(filterArchived ? { archived: true } : {}),
      });
      if (requestId !== documentListRequestRef.current) return;
      setDocuments(res.documents);
      setActiveDocumentId((prev) => {
        if (prev && res.documents.some((d) => d.id === prev)) {
          return prev;
        }
        if (prev && deepLinkDocIdRef.current === prev) {
          return prev;
        }
        return res.documents[0]?.id;
      });
    } catch {
      // Keep current document list if request fails
    }
  }, [activeWorkspaceId, selectedCollectionId, selectedTagId, filterFavorite, filterArchived]);

  useEffect(() => {
    void refreshDocuments();
  }, [refreshDocuments]);

  // FTS5 Full-text search
  useEffect(() => {
    const trimmed = ftsQuery.trim();
    if (!trimmed) {
      setFtsResults([]);
      setFtsLoading(false);
      return;
    }

    let cancelled = false;
    setFtsLoading(true);
    const timer = window.setTimeout(() => {
      api
        .searchDocuments(trimmed, activeWorkspaceId || undefined)
        .then((res) => {
          if (!cancelled) {
            setFtsResults(res.results);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setFtsResults([]);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setFtsLoading(false);
          }
        });
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [ftsQuery, activeWorkspaceId]);

  // Load full details for active document
  const loadActiveDocumentDetails = useCallback(
    async (docId: string) => {
      const requestId = ++documentLoadRequestRef.current;
      pageNavigatedDocIdRef.current = null;
      let detailRes;
      try {
        detailRes = await api.getDocument(docId);
        if (requestId !== documentLoadRequestRef.current) return;
        if (!detailRes?.document?.id || detailRes.document.id !== docId) {
          throw new Error('Document detail mismatch');
        }
      } catch (err) {
        if (requestId !== documentLoadRequestRef.current) return;
        if (err instanceof ApiError && err.status === 404) {
          notify('No se encontró ese documento. Se abrió el primer PDF disponible.', 'error');
          deepLinkDocIdRef.current = undefined;
          setActiveDocumentId((prev) => (prev === docId ? documentsRef.current[0]?.id : prev));
        }
        return;
      }

      if (requestId !== documentLoadRequestRef.current) return;
      // Si el lector cambió de página durante la carga, el detalle (con la página anterior) no la mueve.
      const navigatedWhileLoading = pageNavigatedDocIdRef.current === docId;
      setActiveDocument((prev) =>
        navigatedWhileLoading && prev?.id === docId
          ? { ...detailRes.document, currentPage: prev.currentPage }
          : detailRes.document,
      );
      setVersions(detailRes.versions);
      if (deepLinkDocIdRef.current === docId) {
        deepLinkDocIdRef.current = undefined;
        const targetWorkspaceId = detailRes.document.workspaceId;
        if (targetWorkspaceId) {
          setActiveWorkspaceId((prev) => (prev === targetWorkspaceId ? prev : targetWorkspaceId));
        }
      }
      if (!navigatedWhileLoading) {
        const pending = pendingPageJumpRef.current;
        if (pending && pending.docId === docId) {
          setCurrentPage(Math.max(1, Math.min(detailRes.document.pageCount, pending.page)));
          pendingPageJumpRef.current = null;
        } else {
          setCurrentPage(
            Math.max(1, Math.min(detailRes.document.pageCount, detailRes.document.currentPage)),
          );
        }
      }
      const [annRes, notesRes, backlinksRes, sharesRes] = await Promise.allSettled([
        api.listAnnotations(docId),
        api.listNotes(docId),
        api.listBacklinks(docId),
        api.listShares(docId),
      ]);
      if (requestId !== documentLoadRequestRef.current) return;
      if (annRes.status === 'fulfilled') setAnnotations(annRes.value.annotations);
      if (notesRes.status === 'fulfilled') setNotes(notesRes.value.notes);
      if (backlinksRes.status === 'fulfilled') setBacklinks(backlinksRes.value.notes);
      if (sharesRes.status === 'fulfilled') setShares(sharesRes.value.shares);
    },
    [notify],
  );

  useEffect(() => {
    if (!activeDocumentId) {
      documentLoadRequestRef.current += 1;
      setActiveDocument(null);
      setVersions([]);
      setAnnotations([]);
      setNotes([]);
      setBacklinks([]);
      setShares([]);
      return;
    }

    const fromList = documentsRef.current.find((d) => d.id === activeDocumentId);
    setAnnotations([]);
    setNotes([]);
    setBacklinks([]);
    setShares([]);
    setVersions([]);
    if (fromList) {
      setActiveDocument((prev) => (prev?.id === fromList.id ? prev : fromList));
      const pending = pendingPageJumpRef.current;
      if (pending && pending.docId === fromList.id) {
        setCurrentPage(Math.max(1, Math.min(fromList.pageCount, pending.page)));
      } else {
        setCurrentPage(fromList.currentPage);
      }
    } else {
      setActiveDocument((prev) => (prev?.id === activeDocumentId ? prev : null));
    }

    void loadActiveDocumentDetails(activeDocumentId);
  }, [activeDocumentId, loadActiveDocumentDetails]);

  const syncDocumentInState = useCallback((updated: Document) => {
    setActiveDocument((prev) => (prev?.id === updated.id ? updated : prev));
    setDocuments((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
  }, []);

  // Envía los PATCH de un documento de uno en uno, en el orden en que se emitieron. Un fallo no
  // bloquea los siguientes. `isLatest` indica si es la última petición emitida para ese documento:
  // solo su respuesta debe aplicarse al estado, para que una respuesta antigua no lo revierta.
  const enqueueDocumentPatch = useCallback((docId: string, patch: UpdateDocumentInput) => {
    const seqs = documentPatchSeqRef.current;
    const queues = documentPatchQueueRef.current;
    const seq = (seqs.get(docId) ?? 0) + 1;
    seqs.set(docId, seq);
    const request = (queues.get(docId) ?? Promise.resolve())
      .then(() => api.updateDocument(docId, patch))
      .then((res) => res.document);
    const tail = request.then(
      () => undefined,
      () => undefined,
    );
    queues.set(docId, tail);
    void tail.then(() => {
      if (queues.get(docId) === tail) {
        queues.delete(docId);
      }
    });
    return { request, isLatest: () => seqs.get(docId) === seq };
  }, []);

  // Workspace CRUD
  const handleCreateWorkspace = async (name: string) => {
    try {
      const { workspace } = await api.createWorkspace({ name });
      setWorkspaces((prev) => [...prev, workspace]);
      setActiveWorkspaceId(workspace.id);
      setSelectedCollectionId(undefined);
      notify(`Workspace «${workspace.name}» creado.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al crear workspace', 'error');
    }
  };

  const handleDeleteWorkspace = async (id: string) => {
    try {
      await api.deleteWorkspace(id);
      setWorkspaces((prev) => {
        const remaining = prev.filter((w) => w.id !== id);
        if (activeWorkspaceId === id) {
          setActiveWorkspaceId(remaining[0]?.id ?? '');
        }
        return remaining;
      });
      notify('Workspace eliminado.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al eliminar workspace', 'error');
    }
  };

  // Collection CRUD
  const handleCreateCollection = async (name: string) => {
    if (!activeWorkspaceId) {
      notify('Crea o selecciona un workspace primero.', 'error');
      return;
    }
    try {
      const { collection } = await api.createCollection({
        workspaceId: activeWorkspaceId,
        name,
      });
      setCollections((prev) => [...prev, collection]);
      notify(`Colección «${collection.name}» creada.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al crear colección', 'error');
    }
  };

  const handleDeleteCollection = async (id: string) => {
    try {
      await api.deleteCollection(id);
      setCollections((prev) => prev.filter((c) => c.id !== id));
      if (selectedCollectionId === id) {
        setSelectedCollectionId(undefined);
      }
      notify('Colección eliminada.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al eliminar colección', 'error');
    }
  };

  // Tag CRUD
  const handleCreateTag = async (name: string, color: string) => {
    try {
      const { tag } = await api.createTag({ name, color });
      setTags((prev) => [...prev, tag]);
      notify(`Etiqueta «${tag.name}» creada.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al crear etiqueta', 'error');
    }
  };

  const handleDeleteTag = async (id: string) => {
    try {
      await api.deleteTag(id);
      setTags((prev) => prev.filter((t) => t.id !== id));
      if (selectedTagId === id) {
        setSelectedTagId(undefined);
      }
      notify('Etiqueta eliminada.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al eliminar etiqueta', 'error');
    }
  };

  // Document CRUD & mutations
  const handleUploadPdf = async (file: File) => {
    setUploading(true);
    try {
      const { document: created } = await api.uploadDocument(file, {
        ...(activeWorkspaceId ? { workspaceId: activeWorkspaceId } : {}),
        ...(selectedCollectionId ? { collectionId: selectedCollectionId } : {}),
      });
      setDocuments((prev) => [created, ...prev]);
      setActiveDocumentId(created.id);
      setActiveDocument(created);
      setCurrentPage(1);
      setFileRevision((r) => r + 1);
      setMobileLibraryOpen(false);
      notify(`Documento «${created.title}» subido.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al subir PDF', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleUpdateActiveDocument = async (patch: UpdateDocumentInput) => {
    if (!activeDocument) return;
    const optimistic: Document = {
      ...activeDocument,
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.currentPage !== undefined ? { currentPage: patch.currentPage } : {}),
      ...(patch.zoom !== undefined ? { zoom: patch.zoom } : {}),
      ...(patch.readerTheme !== undefined ? { readerTheme: patch.readerTheme } : {}),
      ...(patch.protectImages !== undefined ? { protectImages: patch.protectImages } : {}),
      ...(patch.favorite !== undefined ? { favorite: patch.favorite } : {}),
      ...(patch.archived !== undefined ? { archived: patch.archived } : {}),
    };
    syncDocumentInState(optimistic);

    const { request, isLatest } = enqueueDocumentPatch(activeDocument.id, patch);
    try {
      const saved = await request;
      if (isLatest()) syncDocumentInState(saved);
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Error al guardar cambios del documento',
        'error',
      );
    }
  };

  const handleChangePage = (page: number) => {
    if (!activeDocument) return;
    const clamped = Math.max(1, Math.min(activeDocument.pageCount, page));
    pageNavigatedDocIdRef.current = activeDocument.id;
    if (pendingPageJumpRef.current?.docId === activeDocument.id) {
      pendingPageJumpRef.current = null;
    }
    setCurrentPage(clamped);
    void handleUpdateActiveDocument({ currentPage: clamped });
  };

  const handleToggleDocFavorite = async (doc: Document) => {
    const { request, isLatest } = enqueueDocumentPatch(doc.id, { favorite: !doc.favorite });
    try {
      const saved = await request;
      if (isLatest()) syncDocumentInState(saved);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al actualizar favorito', 'error');
    }
  };

  const handleToggleDocArchive = async (doc: Document) => {
    const { request, isLatest } = enqueueDocumentPatch(doc.id, { archived: !doc.archived });
    try {
      const saved = await request;
      if (isLatest()) syncDocumentInState(saved);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al actualizar archivo', 'error');
    }
  };

  const handleToggleTagOnActiveDoc = async (tagId: string) => {
    if (!activeDocument) return;
    const existingIds = activeDocument.tags.map((t) => t.id);
    const nextTagIds = existingIds.includes(tagId)
      ? existingIds.filter((id) => id !== tagId)
      : [...existingIds, tagId];
    await handleUpdateActiveDocument({ tagIds: nextTagIds });
  };

  const handleDeleteDocument = async (doc: Document) => {
    try {
      await api.deleteDocument(doc.id);
      setDocuments((prev) => {
        const remaining = prev.filter((d) => d.id !== doc.id);
        if (activeDocumentId === doc.id) {
          setActiveDocumentId(remaining[0]?.id);
        }
        return remaining;
      });
      notify(`Documento «${doc.title}» eliminado.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al eliminar documento', 'error');
    }
  };

  // Annotations
  const handleCreateAnnotation = async (input: CreateAnnotationInput) => {
    if (!activeDocument) return;
    try {
      const { annotation } = await api.createAnnotation(activeDocument.id, input);
      setAnnotations((prev) => [...prev, annotation]);
      notify('Anotación guardada.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al crear anotación', 'error');
    }
  };

  const handleUpdateAnnotation = async (annotationId: string, input: UpdateAnnotationInput) => {
    try {
      const { annotation } = await api.updateAnnotation(annotationId, input);
      setAnnotations((prev) => prev.map((a) => (a.id === annotation.id ? annotation : a)));
      notify('Anotación actualizada.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al actualizar anotación', 'error');
    }
  };

  const handleDeleteAnnotation = async (annotationId: string) => {
    try {
      await api.deleteAnnotation(annotationId);
      setAnnotations((prev) => prev.filter((a) => a.id !== annotationId));
      notify('Anotación eliminada.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al eliminar anotación', 'error');
    }
  };

  const handleBurnAnnotations = async () => {
    if (!activeDocument) return;
    const requestId = documentLoadRequestRef.current;
    const docId = activeDocument.id;
    const affectedShares = activeSharesWithoutAnnotations(shares);
    const shareWarning =
      affectedShares.length > 0
        ? `${affectedShares.length} enlace(s) activo(s) que ocultan anotaciones serán revocados.`
        : 'Si hay enlaces activos que ocultan anotaciones, serán revocados.';
    if (
      !window.confirm(
        `Las anotaciones quedarán incrustadas permanentemente en el PDF. ${shareWarning} ¿Continuar?`,
      )
    )
      return;
    try {
      const { document: updated, version } = await api.burnAnnotations(docId);
      if (requestId !== documentLoadRequestRef.current) return;
      syncDocumentInState(updated);
      setVersions((prev) => [version, ...prev]);
      setFileRevision((r) => r + 1);
      notify(`Anotaciones quemadas en nueva versión v${version.versionNumber}.`, 'success');
    } catch (err) {
      if (requestId !== documentLoadRequestRef.current) return;
      notify(err instanceof Error ? err.message : 'Error al quemar anotaciones', 'error');
      return;
    }
    try {
      const refreshedShares = await api.listShares(docId);
      if (requestId !== documentLoadRequestRef.current) return;
      setShares(refreshedShares.shares);
    } catch {
      // The PDF update succeeded; a failed refresh must not report the save as failed.
    }
  };

  // Notes & Backlinks
  const handleCreateNote = async (input: {
    documentId: string;
    title: string;
    markdown: string;
  }): Promise<Note> => {
    const { note } = await api.createNote(input);
    setNotes((prev) => [note, ...prev]);
    if (activeDocument) {
      api
        .listBacklinks(activeDocument.id)
        .then((res) => setBacklinks(res.notes))
        .catch(() => {});
    }
    notify('Nota creada.', 'success');
    return note;
  };

  const handleUpdateNote = async (
    noteId: string,
    input: { title?: string; markdown?: string },
  ): Promise<Note> => {
    const { note } = await api.updateNote(noteId, input);
    setNotes((prev) => prev.map((n) => (n.id === note.id ? note : n)));
    if (activeDocument) {
      api
        .listBacklinks(activeDocument.id)
        .then((res) => setBacklinks(res.notes))
        .catch(() => {});
    }
    notify('Nota guardada.', 'success');
    return note;
  };

  const handleDeleteNote = async (noteId: string) => {
    await api.deleteNote(noteId);
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
    if (activeDocument) {
      api
        .listBacklinks(activeDocument.id)
        .then((res) => setBacklinks(res.notes))
        .catch(() => {});
    }
    notify('Nota eliminada.', 'success');
  };

  const handleNavigatePdf = (docId: string, page: number) => {
    if (activeDocument && activeDocument.id === docId) {
      handleChangePage(page);
      return;
    }
    pendingPageJumpRef.current = { docId, page };
    setActiveDocumentId(docId);
  };

  // Page Studio & Workbench callbacks
  const handleApplyPageStudio = async (input: PageStudioApplyInput) => {
    if (!activeDocument) return;
    try {
      const { document: updated, version } = await api.applyPageStudio(activeDocument.id, input);
      syncDocumentInState(updated);
      setVersions((prev) => [version, ...prev]);
      setCurrentPage((p) => Math.max(1, Math.min(updated.pageCount, p)));
      setFileRevision((r) => r + 1);
      notify(`Estudio de páginas aplicado (v${version.versionNumber}).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al aplicar estudio de páginas', 'error');
    }
  };

  const handleSplitFromStudio = async (range: string, title?: string) => {
    if (!activeDocument) return;
    try {
      const { document: created } = await api.splitPdf(activeDocument.id, {
        range,
        ...(title ? { title } : {}),
      });
      setDocuments((prev) => [created, ...prev]);
      setActiveDocumentId(created.id);
      setActiveDocument(created);
      setCurrentPage(1);
      notify(`Documento extraído: «${created.title}».`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al dividir PDF', 'error');
    }
  };

  const handleDocumentMutated = (updated: Document, version?: DocumentVersion) => {
    syncDocumentInState(updated);
    if (version) {
      setVersions((prev) => [version, ...prev.filter((v) => v.id !== version.id)]);
    }
    setCurrentPage((p) => Math.max(1, Math.min(updated.pageCount, p)));
    setFileRevision((r) => r + 1);
  };

  const handleDocumentCreated = (created: Document) => {
    setDocuments((prev) => [created, ...prev.filter((d) => d.id !== created.id)]);
    setActiveDocumentId(created.id);
    setActiveDocument(created);
    setCurrentPage(1);
    setFileRevision((r) => r + 1);
    if (created.workspaceId && created.workspaceId !== activeWorkspaceId) {
      setActiveWorkspaceId(created.workspaceId);
    }
    if (created.workspaceId && !workspaces.some((w) => w.id === created.workspaceId)) {
      api
        .listWorkspaces()
        .then((wsRes) => setWorkspaces(wsRes.workspaces))
        .catch(() => {});
    }
  };

  const handleRestoreVersion = async (versionId: string) => {
    if (!activeDocument) return;
    const requestId = documentLoadRequestRef.current;
    const docId = activeDocument.id;
    const affectedShares = activeSharesWithoutAnnotations(shares);
    const containsBurnedAnnotations = getVersionsWithBurnedAnnotations(versions).has(versionId);
    if (containsBurnedAnnotations) {
      const shareWarning =
        affectedShares.length > 0
          ? `${affectedShares.length} enlace(s) activo(s) que ocultan anotaciones serán revocados.`
          : 'Los enlaces activos que oculten anotaciones serán revocados.';
      if (
        !window.confirm(
          `Esta versión contiene anotaciones incrustadas permanentemente en el PDF. ${shareWarning} ¿Continuar?`,
        )
      )
        return;
    }
    const { document: updated, version } = await api.restoreVersion(docId, versionId);
    if (requestId !== documentLoadRequestRef.current) return;
    handleDocumentMutated(updated, version);
    notify(`Versión restaurada (nueva v${version.versionNumber}).`, 'success');
    try {
      const refreshedShares = await api.listShares(docId);
      if (requestId !== documentLoadRequestRef.current) return;
      setShares(refreshedShares.shares);
    } catch {
      // The restore succeeded; the share-list refresh is independent.
    }
  };

  // Shares
  const handleCreateShare = async (input: CreateShareLinkInput) => {
    if (!activeDocument) return;
    try {
      const { share } = await api.createShare(activeDocument.id, input);
      setShares((prev) => [share, ...prev]);
      notify('Enlace compartido creado.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al crear enlace compartido', 'error');
    }
  };

  const handleRevokeShare = async (shareId: string) => {
    try {
      await api.deleteShare(shareId);
      setShares((prev) =>
        prev.map((s) => (s.id === shareId ? { ...s, revokedAt: new Date().toISOString() } : s)),
      );
      notify('Enlace compartido revocado.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al revocar enlace', 'error');
    }
  };

  const activeFileUrl = activeDocument
    ? api.getDocumentFileUrl(activeDocument.id, { cacheBust: fileRevision })
    : '';

  const activeReaderTheme: ReaderTheme = activeDocument?.readerTheme ?? 'light';
  const isReaderTab = activeTab === 'reader';
  const shellTheme: ReaderTheme = isReaderTab ? activeReaderTheme : 'dark';
  const presentation = getReaderThemePresentation(
    shellTheme,
    Boolean(activeDocument?.protectImages),
  );

  return (
    <div
      className={`flex min-h-screen flex-col transition-colors lg:flex-row ${presentation.shellClass}`}
    >
      {mobileLibraryOpen && (
        <div
          aria-hidden="true"
          onClick={() => setMobileLibraryOpen(false)}
          className="fixed inset-0 z-30 bg-slate-950/70 backdrop-blur-xs lg:hidden"
        />
      )}

      <LibrarySidebar
        mobileOpen={mobileLibraryOpen}
        desktopCollapsed={!desktopSidebarOpen}
        theme={shellTheme}
        onCloseMobile={() => setMobileLibraryOpen(false)}
        onOpenChatGpt={() => setChatGptModalOpen(true)}
        workspaces={workspaces}
        activeWorkspaceId={activeWorkspaceId}
        onSelectWorkspace={(id) => {
          setActiveWorkspaceId(id);
          setSelectedCollectionId(undefined);
        }}
        onCreateWorkspace={handleCreateWorkspace}
        onDeleteWorkspace={handleDeleteWorkspace}
        collections={collections}
        selectedCollectionId={selectedCollectionId}
        onSelectCollection={setSelectedCollectionId}
        onCreateCollection={handleCreateCollection}
        onDeleteCollection={handleDeleteCollection}
        tags={tags}
        selectedTagId={selectedTagId}
        onSelectTag={setSelectedTagId}
        onCreateTag={handleCreateTag}
        onDeleteTag={handleDeleteTag}
        filterFavorite={filterFavorite}
        onToggleFavoriteFilter={() => setFilterFavorite((v) => !v)}
        filterArchived={filterArchived}
        onToggleArchivedFilter={() => setFilterArchived((v) => !v)}
        ftsQuery={ftsQuery}
        onFtsQueryChange={setFtsQuery}
        ftsResults={ftsResults}
        ftsLoading={ftsLoading}
        documents={documents}
        activeDocumentId={activeDocumentId}
        onSelectDocument={(id) => {
          setActiveDocumentId(id);
          setHighlightImagesSection(false);
          setMobileLibraryOpen(false);
        }}
        onUploadPdf={handleUploadPdf}
        uploading={uploading}
        onToggleDocFavorite={handleToggleDocFavorite}
        onToggleDocArchive={handleToggleDocArchive}
        onDeleteDocument={handleDeleteDocument}
        onQuickImagesToPdf={() => {
          setActiveTab('workbench');
          setHighlightImagesSection(true);
          setMobileLibraryOpen(false);
        }}
      />

      {/* Main Content Area */}
      <main className="flex min-w-0 flex-1 flex-col">
        {/* Top bar: library + title + desktop tabs + Más */}
        <header
          ref={headerRef}
          className={`relative min-w-0 border-b px-2 py-1 transition-colors sm:px-4 ${presentation.chromeClass}`}
        >
          <div ref={headerRowRef} className="flex flex-nowrap items-center gap-1">
            <button
              ref={mobileLibraryToggleRef}
              type="button"
              data-testid="mobile-library-toggle"
              aria-label="Abrir biblioteca"
              onClick={() => setMobileLibraryOpen(true)}
              className={`inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border lg:hidden ${presentation.controlClass}`}
            >
              <Menu className="h-4 w-4 opacity-80" aria-hidden="true" />
            </button>

            <button
              ref={desktopLibraryToggleRef}
              type="button"
              data-testid="desktop-library-toggle"
              aria-label="Alternar biblioteca"
              aria-expanded={desktopSidebarOpen}
              onClick={() => setDesktopSidebarOpen((v) => !v)}
              title="Mostrar u ocultar biblioteca (b)"
              className={`hidden shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-semibold transition lg:inline-flex ${presentation.controlClass}`}
            >
              {desktopSidebarOpen ? (
                <PanelLeftClose className="h-4 w-4 opacity-80" aria-hidden="true" />
              ) : (
                <PanelLeftOpen className="h-4 w-4 opacity-80" aria-hidden="true" />
              )}
              {!desktopSidebarOpen && (
                <span className="text-xs font-bold tracking-tight">OmniPDF</span>
              )}
            </button>

            <div ref={headerTitleRef} className="min-w-0 flex-1">
              {activeDocument ? (
                <h2 className="truncate text-sm font-semibold sm:text-base">
                  {activeDocument.title}
                </h2>
              ) : (
                <p className={`truncate text-sm ${presentation.mutedTextClass}`}>OmniPDF</p>
              )}
            </div>

            {desktopLayout && (
              <nav
                ref={headerNavRef}
                aria-label="Vistas principales"
                className="flex shrink-0 flex-nowrap gap-0.5"
              >
                {TAB_ITEMS.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      data-testid={tab.testId}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => {
                        setActiveTab(tab.id);
                        if (tab.id !== 'workbench') {
                          setHighlightImagesSection(false);
                        }
                      }}
                      aria-label={tab.label}
                      title={tab.label}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-semibold whitespace-nowrap transition ${
                        active
                          ? `${presentation.accentClass} border-transparent shadow-sm`
                          : presentation.controlClass
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className={compactHeaderTabs ? 'sr-only' : undefined}>{tab.label}</span>
                    </button>
                  );
                })}
              </nav>
            )}

            <button
              ref={moreToggleRef}
              type="button"
              data-testid="app-more-menu-toggle"
              aria-label="Más"
              aria-haspopup="menu"
              aria-expanded={moreMenuOpen}
              onClick={() => {
                setMoreMenuOpen((open) => {
                  const next = !open;
                  if (next) {
                    setReaderCloseToken((token) => token + 1);
                  }
                  return next;
                });
              }}
              className={`inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border lg:min-h-0 lg:min-w-0 lg:px-2.5 lg:py-1.5 ${presentation.controlClass}`}
            >
              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {moreMenuOpen && (
            <div
              ref={moreMenuRef}
              data-testid="app-more-menu"
              role="menu"
              aria-label="Más opciones"
              className={`absolute top-full right-2 z-40 mt-1 max-h-[min(70dvh,calc(100dvh-4.5rem))] w-[min(100%-1rem,20rem)] overflow-y-auto rounded-xl border p-2 shadow-xl ${presentation.popoverClass}`}
            >
              {!desktopLayout && (
                <nav aria-label="Vistas principales" className="mb-2 flex flex-col gap-1">
                  {TAB_ITEMS.map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="menuitem"
                        data-testid={tab.testId}
                        aria-current={active ? 'page' : undefined}
                        onClick={() => {
                          setActiveTab(tab.id);
                          setMoreMenuOpen(false);
                          if (tab.id !== 'workbench') {
                            setHighlightImagesSection(false);
                          }
                        }}
                        className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                          active
                            ? `${presentation.accentClass} border-transparent shadow-sm`
                            : presentation.controlClass
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </nav>
              )}

              {activeDocument && (
                <div
                  className={`mb-2 rounded-lg border px-2.5 py-2 text-xs ${presentation.subtleSurfaceClass}`}
                >
                  <p className="font-medium">
                    {activeDocument.pageCount} pág. · {formatBytes(activeDocument.sizeBytes)}
                  </p>
                  <a
                    href={api.getDocumentFileUrl(activeDocument.id, { download: true })}
                    download={activeDocument.originalFilename}
                    role="menuitem"
                    className={`mt-2 inline-flex min-h-[40px] items-center gap-1 rounded-md border px-2 py-1 text-xs transition ${presentation.controlClass}`}
                    onClick={() => setMoreMenuOpen(false)}
                  >
                    <Download className="h-3 w-3" />
                    <span>Descargar</span>
                  </a>
                </div>
              )}

              {activeDocument && tags.length > 0 && (
                <div className="mb-2 flex flex-wrap items-center gap-1">
                  <TagIcon className="h-3 w-3 text-slate-500" />
                  {tags.map((t) => {
                    const assigned = activeDocument.tags.some((dt) => dt.id === t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => void handleToggleTagOnActiveDoc(t.id)}
                        className={`inline-flex min-h-[40px] items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] transition ${
                          assigned
                            ? 'border-indigo-400 bg-indigo-500/25 text-white'
                            : `${presentation.controlClass}`
                        }`}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: t.color }}
                        />
                        {t.name}
                      </button>
                    );
                  })}
                </div>
              )}

              <button
                type="button"
                role="menuitem"
                data-testid="open-chatgpt-modal-btn"
                onClick={(event) => {
                  chatGptOpenerRef.current = moreToggleRef.current;
                  setChatGptModalOpen(true);
                  setMoreMenuOpen(false);
                  void event;
                }}
                className={`mb-1 inline-flex min-h-[40px] w-full items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${presentation.controlClass}`}
              >
                <Bot className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                <span>ChatGPT</span>
              </button>

              {isInstalled ? (
                <span
                  data-testid="pwa-installed-badge"
                  className={`inline-flex min-h-[40px] w-full items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${presentation.subtleSurfaceClass}`}
                >
                  <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                  <span>App instalada</span>
                </span>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  data-testid="install-pwa-btn"
                  onClick={() => {
                    void promptInstall().then((outcome) => {
                      if (outcome === 'accepted') {
                        notify('OmniPDF instalada como aplicación.');
                      } else if (outcome === 'manual') {
                        notify(
                          'Para instalar como App: usa el icono "Instalar" en la barra de Chrome/Edge o "Agregar a pantalla de inicio" en móvil.',
                        );
                      }
                    });
                  }}
                  title={
                    canPrompt
                      ? 'Instalar OmniPDF como aplicación de escritorio o móvil'
                      : 'Cómo instalar OmniPDF como App (PWA)'
                  }
                  className={`inline-flex min-h-[40px] w-full items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${presentation.controlClass}`}
                >
                  <Smartphone className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
                  <span>Instalar App</span>
                </button>
              )}
            </div>
          )}
        </header>

        {/* Feedback banner */}
        {toast && (
          <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex justify-center px-3 lg:bottom-4">
            <div
              role="status"
              className={`pointer-events-auto flex max-w-lg items-center justify-between rounded-lg border px-3 py-2 text-xs shadow-xl ${
                toast.kind === 'error'
                  ? presentation.noticeErrorClass
                  : presentation.noticeSuccessClass
              }`}
            >
              <span>{toast.message}</span>
              <button
                type="button"
                aria-label="Cerrar notificación"
                onClick={() => setToast(null)}
                className={`ml-3 inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded p-0.5 ${presentation.isDark ? 'hover:bg-white/10' : 'hover:bg-black/10'}`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Active Tab Viewport */}
        <div className="flex-1 overflow-y-auto p-1 sm:p-5">
          {activeTab === 'workbench' ? (
            <WorkbenchTab
              document={activeDocument ?? undefined}
              documents={documents}
              activeWorkspaceId={activeWorkspaceId}
              versions={versions}
              onDocumentMutated={handleDocumentMutated}
              onDocumentCreated={handleDocumentCreated}
              onRestoreVersion={handleRestoreVersion}
              onNotify={notify}
              highlightImagesSection={highlightImagesSection}
            />
          ) : !activeDocument ? (
            <div
              className={`mx-auto mt-10 max-w-lg space-y-4 rounded-2xl border p-8 text-center ${presentation.chromeClass}`}
            >
              <div
                className={`mx-auto flex h-12 w-12 items-center justify-center rounded-xl ${presentation.subtleSurfaceClass}`}
              >
                <Upload className="h-6 w-6 opacity-80" />
              </div>
              <h2 className="text-lg font-semibold">Sube o selecciona un PDF para comenzar</h2>
              <p className={`text-sm ${presentation.mutedTextClass}`}>
                Lectura minimalista y cómoda en celular o escritorio con explicaciones de contexto,
                notas bidireccionales y workbench PDF.
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setChatGptModalOpen(true)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${presentation.accentClass}`}
                >
                  <Bot className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Conectar ChatGPT o pegar texto</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMobileLibraryOpen(true)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold lg:hidden ${presentation.controlClass}`}
                >
                  <Menu className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Abrir biblioteca</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('workbench');
                    setHighlightImagesSection(true);
                  }}
                  className={`rounded-lg border px-3.5 py-2 text-xs font-medium ${presentation.controlClass}`}
                >
                  Crear PDF desde imágenes
                </button>
              </div>
            </div>
          ) : activeTab === 'reader' ? (
            <ReaderTab
              document={activeDocument}
              fileUrl={activeFileUrl}
              currentPage={currentPage}
              onChangePage={handleChangePage}
              annotations={annotations}
              initialReadingMode={preferredReadingMode}
              onUpdateDocument={handleUpdateActiveDocument}
              onCreateAnnotation={handleCreateAnnotation}
              onUpdateAnnotation={handleUpdateAnnotation}
              onDeleteAnnotation={handleDeleteAnnotation}
              onBurnAnnotations={handleBurnAnnotations}
              onNotify={notify}
              closeOverlaysToken={readerCloseToken}
              onOverlayOpen={() => setMoreMenuOpen(false)}
            />
          ) : activeTab === 'notes' ? (
            <NotesTab
              document={activeDocument}
              fileUrl={activeFileUrl}
              currentPage={currentPage}
              onChangePage={handleChangePage}
              annotations={annotations}
              notes={notes}
              backlinks={backlinks}
              onCreateNote={handleCreateNote}
              onUpdateNote={handleUpdateNote}
              onDeleteNote={handleDeleteNote}
              onNavigatePdf={handleNavigatePdf}
            />
          ) : activeTab === 'studio' ? (
            <PageStudioTab
              document={activeDocument}
              fileUrl={activeFileUrl}
              onApplyStudio={handleApplyPageStudio}
              onSplitPdf={handleSplitFromStudio}
            />
          ) : (
            <ShareTab
              document={activeDocument}
              shares={shares}
              onCreateShare={handleCreateShare}
              onRevokeShare={handleRevokeShare}
              onNotify={notify}
            />
          )}
        </div>
      </main>

      <ChatGptConnectModal
        open={chatGptModalOpen}
        onClose={() => {
          setChatGptModalOpen(false);
          (chatGptOpenerRef.current ?? moreToggleRef.current)?.focus();
        }}
        onDocumentCreated={(doc) => {
          handleDocumentCreated(doc);
          setActiveTab('reader');
          setMobileLibraryOpen(false);
        }}
        onNotify={notify}
      />
    </div>
  );
}
