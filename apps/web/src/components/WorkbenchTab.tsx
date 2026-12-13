import { useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  AlertTriangle,
  Combine,
  Droplet,
  EyeOff,
  FileDiff,
  FileSearch,
  Hash,
  History,
  ImagePlus,
  Minimize2,
  PenLine,
  RotateCcw,
  Scissors,
} from 'lucide-react';
import type {
  DiffResult,
  Document,
  DocumentVersion,
  OcrResult,
  PageNumbersInput,
} from '@omnipdf/shared';
import { api } from '../lib/api';
import type { CompressPdfStats, DocumentTextResponse } from '../lib/api';
import { formatBytes, formatDate } from '../lib/format';

export interface WorkbenchTabProps {
  document: Document | undefined;
  documents: Document[];
  activeWorkspaceId: string;
  versions: DocumentVersion[];
  onDocumentMutated: (doc: Document, version?: DocumentVersion) => void;
  onDocumentCreated: (doc: Document) => void;
  onRestoreVersion: (versionId: string) => Promise<void>;
  onNotify: (message: string, kind?: 'success' | 'error') => void;
  highlightImagesSection?: boolean;
}

export function WorkbenchTab({
  document: doc,
  documents,
  activeWorkspaceId,
  versions,
  onDocumentMutated,
  onDocumentCreated,
  onRestoreVersion,
  onNotify,
  highlightImagesSection = false,
}: WorkbenchTabProps) {
  const [busyTool, setBusyTool] = useState<string | null>(null);

  // Merge state
  const [mergeSelectedIds, setMergeSelectedIds] = useState<string[]>([]);
  const [mergeTitle, setMergeTitle] = useState('');

  // Split state
  const [splitRange, setSplitRange] = useState('1');
  const [splitTitle, setSplitTitle] = useState('');

  // Watermark state
  const [wmText, setWmText] = useState('CONFIDENCIAL');
  const [wmOpacity, setWmOpacity] = useState(0.25);
  const [wmFontSize, setWmFontSize] = useState(48);
  const [wmAngle, setWmAngle] = useState(45);
  const [wmColor, setWmColor] = useState('#94a3b8');

  // Page numbers state
  const [pnPosition, setPnPosition] =
    useState<NonNullable<PageNumbersInput['position']>>('bottom-center');
  const [pnStartFrom, setPnStartFrom] = useState(1);
  const [pnFontSize, setPnFontSize] = useState(10);
  const [pnPrefix, setPnPrefix] = useState('Pág. ');

  // Sign state
  const [signerName, setSignerName] = useState('');
  const [signReason, setSignReason] = useState('Aprobación de documento');
  const [signPage, setSignPage] = useState(1);
  const [signX, setSignX] = useState(0.6);
  const [signY, setSignY] = useState(0.85);

  // Redact state
  const [redactPage, setRedactPage] = useState(1);
  const [redactX, setRedactX] = useState(0.1);
  const [redactY, setRedactY] = useState(0.1);
  const [redactWidth, setRedactWidth] = useState(0.35);
  const [redactHeight, setRedactHeight] = useState(0.08);
  const [redactLabel, setRedactLabel] = useState('CENSURADO');

  // Compress state
  const [useObjectStreams, setUseObjectStreams] = useState(true);
  const [compressStats, setCompressStats] = useState<CompressPdfStats | null>(null);

  // Images -> PDF state
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [imagesTitle, setImagesTitle] = useState('');

  // OCR / Extract text state
  const [ocrLanguage, setOcrLanguage] = useState('spa');
  const [ocrResult, setOcrResult] = useState<OcrResult | null>(null);
  const [extractedText, setExtractedText] = useState<DocumentTextResponse | null>(null);

  // Diff state
  const otherDocs = documents.filter((d) => d.id !== doc?.id);
  const [diffTargetId, setDiffTargetId] = useState<string>('');
  const [diffResult, setDiffResult] = useState<DiffResult | null>(null);

  const effectiveDiffTargetId =
    diffTargetId && otherDocs.some((d) => d.id === diffTargetId)
      ? diffTargetId
      : (otherDocs[0]?.id ?? '');

  const runTool = async (name: string, fn: () => Promise<void>) => {
    setBusyTool(name);
    try {
      await fn();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : `Error al ejecutar ${name}`, 'error');
    } finally {
      setBusyTool(null);
    }
  };

  const toggleMergeId = (id: string) => {
    setMergeSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleMerge = (e: FormEvent) => {
    e.preventDefault();
    if (mergeSelectedIds.length < 2) {
      onNotify('Selecciona al menos 2 PDFs para unir.', 'error');
      return;
    }
    void runTool('merge', async () => {
      const { document: created } = await api.mergePdfs({
        documentIds: mergeSelectedIds,
        ...(mergeTitle.trim() ? { title: mergeTitle.trim() } : {}),
        ...(activeWorkspaceId ? { workspaceId: activeWorkspaceId } : {}),
      });
      onDocumentCreated(created);
      setMergeSelectedIds([]);
      setMergeTitle('');
      onNotify(`PDF unido creado: ${created.title}`, 'success');
    });
  };

  const handleImagesChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    setImageFiles(files);
  };

  const handleImagesToPdf = (e: FormEvent) => {
    e.preventDefault();
    if (imageFiles.length === 0) {
      onNotify('Selecciona al menos una imagen PNG o JPEG.', 'error');
      return;
    }
    void runTool('images', async () => {
      const { document: created } = await api.imagesToPdf(imageFiles, {
        ...(imagesTitle.trim() ? { title: imagesTitle.trim() } : {}),
        ...(activeWorkspaceId ? { workspaceId: activeWorkspaceId } : {}),
      });
      onDocumentCreated(created);
      setImageFiles([]);
      setImagesTitle('');
      onNotify(`PDF generado desde imágenes: ${created.title}`, 'success');
    });
  };

  const handleSplit = (e: FormEvent) => {
    e.preventDefault();
    if (!doc) return;
    void runTool('split', async () => {
      const { document: created } = await api.splitPdf(doc.id, {
        range: splitRange.trim(),
        ...(splitTitle.trim() ? { title: splitTitle.trim() } : {}),
      });
      onDocumentCreated(created);
      setSplitTitle('');
      onNotify(`PDF dividido creado: ${created.title}`, 'success');
    });
  };

  const handleWatermark = (e: FormEvent) => {
    e.preventDefault();
    if (!doc || !wmText.trim()) return;
    void runTool('watermark', async () => {
      const { document: updated, version } = await api.watermarkPdf(doc.id, {
        text: wmText.trim(),
        opacity: wmOpacity,
        fontSize: wmFontSize,
        angle: wmAngle,
        color: wmColor,
      });
      onDocumentMutated(updated, version);
      onNotify(`Marca de agua aplicada (v${version.versionNumber}).`, 'success');
    });
  };

  const handlePageNumbers = (e: FormEvent) => {
    e.preventDefault();
    if (!doc) return;
    void runTool('page-numbers', async () => {
      const { document: updated, version } = await api.addPageNumbers(doc.id, {
        position: pnPosition,
        startFrom: pnStartFrom,
        fontSize: pnFontSize,
        prefix: pnPrefix,
      });
      onDocumentMutated(updated, version);
      onNotify(`Numeración añadida (v${version.versionNumber}).`, 'success');
    });
  };

  const handleSign = (e: FormEvent) => {
    e.preventDefault();
    if (!doc || !signerName.trim()) return;
    void runTool('sign', async () => {
      const { document: updated, version } = await api.signPdf(doc.id, {
        signerName: signerName.trim(),
        ...(signReason.trim() ? { reason: signReason.trim() } : {}),
        pageNumber: Math.max(1, Math.min(doc.pageCount, signPage)),
        x: signX,
        y: signY,
      });
      onDocumentMutated(updated, version);
      onNotify(`Documento firmado (v${version.versionNumber}).`, 'success');
    });
  };

  const handleRedact = (e: FormEvent) => {
    e.preventDefault();
    if (!doc) return;
    void runTool('redact', async () => {
      const { document: updated, version } = await api.redactPdf(doc.id, {
        pageNumber: Math.max(1, Math.min(doc.pageCount, redactPage)),
        rect: {
          x: redactX,
          y: redactY,
          width: redactWidth,
          height: redactHeight,
        },
        ...(redactLabel.trim() ? { label: redactLabel.trim() } : {}),
      });
      onDocumentMutated(updated, version);
      onNotify(`Área redactada visualmente (v${version.versionNumber}).`, 'success');
    });
  };

  const handleCompress = (e: FormEvent) => {
    e.preventDefault();
    if (!doc) return;
    void runTool('compress', async () => {
      const {
        document: updated,
        version,
        stats,
      } = await api.compressPdf(doc.id, {
        useObjectStreams,
      });
      setCompressStats(stats);
      onDocumentMutated(updated, version);
      onNotify(`PDF comprimido (v${version.versionNumber}).`, 'success');
    });
  };

  const handleOcr = (e: FormEvent) => {
    e.preventDefault();
    if (!doc) return;
    void runTool('ocr', async () => {
      const { ocr, document: updated } = await api.ocrPdf(doc.id, { language: ocrLanguage });
      setOcrResult(ocr);
      onDocumentMutated(updated);
      onNotify(`OCR completado con motor ${ocr.engine}.`, 'success');
    });
  };

  const handleExtractText = () => {
    if (!doc) return;
    void runTool('extract-text', async () => {
      const result = await api.getDocumentText(doc.id);
      setExtractedText(result);
      onNotify(`Texto extraído de ${result.pages.length} página(s).`, 'success');
    });
  };

  const handleDiff = (e: FormEvent) => {
    e.preventDefault();
    if (!doc || !effectiveDiffTargetId) return;
    void runTool('diff', async () => {
      const { diff } = await api.diffPdfs(doc.id, { targetDocumentId: effectiveDiffTargetId });
      setDiffResult(diff);
      onNotify('Comparación PDF completada.', 'success');
    });
  };

  return (
    <div className="space-y-5">
      {/* Multi-document / Creation tools (work with or without active doc) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Merge PDFs */}
        <form
          onSubmit={handleMerge}
          className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-4"
        >
          <div className="flex items-center gap-2">
            <Combine className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-white">Unir PDFs (Merge)</h3>
          </div>
          <p className="text-xs text-slate-400">
            Selecciona 2 o más documentos de la biblioteca en el orden deseado.
          </p>
          <div className="max-h-32 space-y-1 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950 p-2">
            {documents.length === 0 ? (
              <p className="text-xs text-slate-500">No hay documentos disponibles.</p>
            ) : (
              documents.map((item) => (
                <label
                  key={item.id}
                  className="flex cursor-pointer items-center gap-2 text-xs text-slate-200"
                >
                  <input
                    type="checkbox"
                    checked={mergeSelectedIds.includes(item.id)}
                    onChange={() => toggleMergeId(item.id)}
                    className="rounded border-slate-600 bg-slate-800 text-indigo-500"
                  />
                  <span className="truncate">{item.title}</span>
                  <span className="ml-auto text-[10px] text-slate-500">{item.pageCount} pág.</span>
                </label>
              ))
            )}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={mergeTitle}
              onChange={(e) => setMergeTitle(e.target.value)}
              placeholder="Título del PDF unido (opcional)"
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
            />
            <button
              type="submit"
              disabled={busyTool === 'merge' || mergeSelectedIds.length < 2}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
            >
              {busyTool === 'merge' ? 'Uniendo...' : `Unir (${mergeSelectedIds.length})`}
            </button>
          </div>
        </form>

        {/* Images -> PDF */}
        <form
          onSubmit={handleImagesToPdf}
          data-testid="workbench-images-to-pdf-section"
          className={`space-y-3 rounded-xl border p-4 ${
            highlightImagesSection
              ? 'border-indigo-500 bg-indigo-950/20'
              : 'border-slate-800 bg-slate-900/80'
          }`}
        >
          <div className="flex items-center gap-2">
            <ImagePlus className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-white">Imágenes → PDF</h3>
          </div>
          <p className="text-xs text-slate-400">
            Combina imágenes PNG o JPEG en un documento PDF multipágina.
          </p>
          <input
            type="file"
            multiple
            accept="image/png,image/jpeg,.png,.jpg,.jpeg"
            aria-label="Seleccionar imágenes para convertir a PDF"
            onChange={handleImagesChange}
            className="block w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-300 file:mr-2 file:rounded file:border-0 file:bg-indigo-600 file:px-2 file:py-1 file:text-xs file:text-white"
          />
          {imageFiles.length > 0 && (
            <p className="text-[11px] text-indigo-300">
              {imageFiles.length} imagen(es): {imageFiles.map((f) => f.name).join(', ')}
            </p>
          )}
          <div className="flex gap-2">
            <input
              type="text"
              value={imagesTitle}
              onChange={(e) => setImagesTitle(e.target.value)}
              placeholder="Título del PDF resultante"
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
            />
            <button
              type="submit"
              disabled={busyTool === 'images' || imageFiles.length === 0}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
            >
              {busyTool === 'images' ? 'Generando...' : 'Crear PDF'}
            </button>
          </div>
        </form>
      </div>

      {/* Document-scoped Workbench Tools */}
      {!doc ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-center text-sm text-slate-400">
          Selecciona un documento en la biblioteca para usar las herramientas de edición, OCR, Diff
          e historial de versiones.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Watermark */}
            <form
              onSubmit={handleWatermark}
              className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-4"
            >
              <div className="flex items-center gap-2">
                <Droplet className="h-4 w-4 text-sky-400" />
                <h3 className="text-sm font-semibold text-white">Marca de agua</h3>
              </div>
              <input
                type="text"
                aria-label="Texto de marca de agua"
                value={wmText}
                onChange={(e) => setWmText(e.target.value)}
                placeholder="Texto de la marca de agua"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
              />
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <label className="space-y-1 text-[11px] text-slate-400">
                  <span>Opacidad</span>
                  <input
                    type="number"
                    step="0.05"
                    min={0.05}
                    max={1}
                    value={wmOpacity}
                    onChange={(e) => setWmOpacity(Number(e.target.value))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                  />
                </label>
                <label className="space-y-1 text-[11px] text-slate-400">
                  <span>Tamaño</span>
                  <input
                    type="number"
                    min={8}
                    max={144}
                    value={wmFontSize}
                    onChange={(e) => setWmFontSize(Number(e.target.value))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                  />
                </label>
                <label className="space-y-1 text-[11px] text-slate-400">
                  <span>Ángulo</span>
                  <input
                    type="number"
                    min={-180}
                    max={180}
                    value={wmAngle}
                    onChange={(e) => setWmAngle(Number(e.target.value))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                  />
                </label>
                <label className="space-y-1 text-[11px] text-slate-400">
                  <span>Color</span>
                  <input
                    type="color"
                    value={wmColor}
                    onChange={(e) => setWmColor(e.target.value)}
                    className="h-7 w-full rounded border border-slate-700 bg-slate-950 p-0.5"
                  />
                </label>
              </div>
              <button
                type="submit"
                data-testid="workbench-watermark-submit"
                disabled={busyTool === 'watermark' || !wmText.trim()}
                className="w-full rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
              >
                {busyTool === 'watermark' ? 'Aplicando...' : 'Aplicar marca de agua'}
              </button>
            </form>

            {/* Page Numbers */}
            <form
              onSubmit={handlePageNumbers}
              className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-4"
            >
              <div className="flex items-center gap-2">
                <Hash className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-white">Numerar páginas</h3>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 text-[11px] text-slate-400">
                  <span>Posición</span>
                  <select
                    value={pnPosition}
                    onChange={(e) =>
                      setPnPosition(e.target.value as NonNullable<PageNumbersInput['position']>)
                    }
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                  >
                    <option value="bottom-center">Inferior centro</option>
                    <option value="bottom-right">Inferior derecha</option>
                    <option value="top-right">Superior derecha</option>
                  </select>
                </label>
                <label className="space-y-1 text-[11px] text-slate-400">
                  <span>Prefijo</span>
                  <input
                    type="text"
                    value={pnPrefix}
                    onChange={(e) => setPnPrefix(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                  />
                </label>
                <label className="space-y-1 text-[11px] text-slate-400">
                  <span>Empezar desde</span>
                  <input
                    type="number"
                    min={1}
                    value={pnStartFrom}
                    onChange={(e) => setPnStartFrom(Number(e.target.value))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                  />
                </label>
                <label className="space-y-1 text-[11px] text-slate-400">
                  <span>Tamaño fuente</span>
                  <input
                    type="number"
                    min={6}
                    max={48}
                    value={pnFontSize}
                    onChange={(e) => setPnFontSize(Number(e.target.value))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={busyTool === 'page-numbers'}
                className="w-full rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
              >
                {busyTool === 'page-numbers' ? 'Numerando...' : 'Aplicar numeración'}
              </button>
            </form>

            {/* Split by range */}
            <form
              onSubmit={handleSplit}
              className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-4"
            >
              <div className="flex items-center gap-2">
                <Scissors className="h-4 w-4 text-amber-400" />
                <h3 className="text-sm font-semibold text-white">Dividir por rango</h3>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  aria-label="Rango para dividir PDF"
                  value={splitRange}
                  onChange={(e) => setSplitRange(e.target.value)}
                  placeholder="Ej: 1-2, 4"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  type="text"
                  value={splitTitle}
                  onChange={(e) => setSplitTitle(e.target.value)}
                  placeholder="Título nuevo (opcional)"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <button
                type="submit"
                disabled={busyTool === 'split' || !splitRange.trim()}
                className="w-full rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
              >
                {busyTool === 'split' ? 'Dividiendo...' : 'Dividir documento'}
              </button>
            </form>

            {/* Sign PDF */}
            <form
              onSubmit={handleSign}
              className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-4"
            >
              <div className="flex items-center gap-2">
                <PenLine className="h-4 w-4 text-violet-400" />
                <h3 className="text-sm font-semibold text-white">Firmar PDF</h3>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  aria-label="Nombre del firmante"
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  placeholder="Nombre del firmante"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  type="text"
                  aria-label="Motivo de la firma"
                  value={signReason}
                  onChange={(e) => setSignReason(e.target.value)}
                  placeholder="Motivo (opcional)"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1 text-[11px] text-slate-400">
                  <span>Página</span>
                  <input
                    type="number"
                    min={1}
                    max={doc.pageCount}
                    value={signPage}
                    onChange={(e) => setSignPage(Number(e.target.value))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                  />
                </label>
                <label className="space-y-1 text-[11px] text-slate-400">
                  <span>Posición X</span>
                  <input
                    type="number"
                    step="0.05"
                    min={0}
                    max={1}
                    value={signX}
                    onChange={(e) => setSignX(Number(e.target.value))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                  />
                </label>
                <label className="space-y-1 text-[11px] text-slate-400">
                  <span>Posición Y</span>
                  <input
                    type="number"
                    step="0.05"
                    min={0}
                    max={1}
                    value={signY}
                    onChange={(e) => setSignY(Number(e.target.value))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={busyTool === 'sign' || !signerName.trim()}
                className="w-full rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
              >
                {busyTool === 'sign' ? 'Firmando...' : 'Estampar firma en PDF'}
              </button>
            </form>

            {/* Redact Area */}
            <form
              onSubmit={handleRedact}
              className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-4"
            >
              <div className="flex items-center gap-2">
                <EyeOff className="h-4 w-4 text-rose-400" />
                <h3 className="text-sm font-semibold text-white">Censurar / Redactar área</h3>
              </div>

              <div
                role="note"
                data-testid="redact-visual-warning"
                className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-200"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <span>
                  Aviso: esta herramienta aplica una redacción visual mediante superposición opaca
                  sobre la página; no garantiza la eliminación forense del texto subyacente.
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <label className="space-y-1 text-[11px] text-slate-400">
                  <span>Página</span>
                  <input
                    type="number"
                    min={1}
                    max={doc.pageCount}
                    value={redactPage}
                    onChange={(e) => setRedactPage(Number(e.target.value))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                  />
                </label>
                <label className="space-y-1 text-[11px] text-slate-400">
                  <span>X (0..1)</span>
                  <input
                    type="number"
                    step="0.05"
                    min={0}
                    max={1}
                    value={redactX}
                    onChange={(e) => setRedactX(Number(e.target.value))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                  />
                </label>
                <label className="space-y-1 text-[11px] text-slate-400">
                  <span>Y (0..1)</span>
                  <input
                    type="number"
                    step="0.05"
                    min={0}
                    max={1}
                    value={redactY}
                    onChange={(e) => setRedactY(Number(e.target.value))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                  />
                </label>
                <label className="space-y-1 text-[11px] text-slate-400">
                  <span>Ancho</span>
                  <input
                    type="number"
                    step="0.05"
                    min={0.01}
                    max={1}
                    value={redactWidth}
                    onChange={(e) => setRedactWidth(Number(e.target.value))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                  />
                </label>
                <label className="space-y-1 text-[11px] text-slate-400">
                  <span>Alto</span>
                  <input
                    type="number"
                    step="0.05"
                    min={0.01}
                    max={1}
                    value={redactHeight}
                    onChange={(e) => setRedactHeight(Number(e.target.value))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                  />
                </label>
                <label className="space-y-1 text-[11px] text-slate-400">
                  <span>Etiqueta</span>
                  <input
                    type="text"
                    value={redactLabel}
                    onChange={(e) => setRedactLabel(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={busyTool === 'redact'}
                className="w-full rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-40"
              >
                {busyTool === 'redact' ? 'Censurando...' : 'Aplicar redacción visual'}
              </button>
            </form>

            {/* Compress PDF */}
            <form
              onSubmit={handleCompress}
              className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-4"
            >
              <div className="flex items-center gap-2">
                <Minimize2 className="h-4 w-4 text-teal-400" />
                <h3 className="text-sm font-semibold text-white">Comprimir PDF</h3>
              </div>
              <p className="text-xs text-slate-400">
                Optimiza la estructura del documento actual ({formatBytes(doc.sizeBytes)}).
              </p>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={useObjectStreams}
                  onChange={(e) => setUseObjectStreams(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-800 text-indigo-500"
                />
                <span>Usar flujos de objetos comprimidos (Object Streams)</span>
              </label>

              <button
                type="submit"
                data-testid="workbench-compress-submit"
                disabled={busyTool === 'compress'}
                className="w-full rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
              >
                {busyTool === 'compress' ? 'Comprimiendo...' : 'Comprimir PDF'}
              </button>

              {compressStats && (
                <div
                  data-testid="compress-stats-result"
                  className="grid grid-cols-3 gap-2 rounded-lg border border-teal-500/30 bg-teal-950/30 p-2.5 text-center text-xs"
                >
                  <div>
                    <div className="text-[10px] text-slate-400">Original</div>
                    <div className="font-semibold text-white">
                      {formatBytes(compressStats.originalBytes)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">Comprimido</div>
                    <div className="font-semibold text-teal-300">
                      {formatBytes(compressStats.compressedBytes)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">Ahorrado</div>
                    <div className="font-semibold text-emerald-300">
                      {formatBytes(compressStats.savedBytes)}
                    </div>
                  </div>
                </div>
              )}
            </form>
          </div>

          {/* OCR / Text Extraction & Diff */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* OCR & Extract Text */}
            <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-4">
              <div className="flex items-center gap-2">
                <FileSearch className="h-4 w-4 text-cyan-400" />
                <h3 className="text-sm font-semibold text-white">OCR / Extraer texto</h3>
              </div>

              <form onSubmit={handleOcr} className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Idioma OCR"
                  value={ocrLanguage}
                  onChange={(e) => setOcrLanguage(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="spa">Español (spa)</option>
                  <option value="eng">Inglés (eng)</option>
                  <option value="spa+eng">Español + Inglés</option>
                </select>
                <button
                  type="submit"
                  disabled={busyTool === 'ocr'}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
                >
                  {busyTool === 'ocr' ? 'Ejecutando OCR...' : 'Ejecutar OCR'}
                </button>
                <button
                  type="button"
                  disabled={busyTool === 'extract-text'}
                  onClick={handleExtractText}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                >
                  {busyTool === 'extract-text' ? 'Extrayendo...' : 'Ver texto extraído'}
                </button>
              </form>

              {ocrResult && (
                <div className="space-y-1.5 rounded-lg border border-cyan-500/30 bg-slate-950 p-3 text-xs">
                  <div className="flex items-center justify-between text-[11px] text-cyan-300">
                    <span>Motor: {ocrResult.engine}</span>
                    <span>Idioma: {ocrResult.language}</span>
                  </div>
                  <pre className="max-h-36 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-slate-200">
                    {ocrResult.fullText || '(Sin texto detectado)'}
                  </pre>
                </div>
              )}

              {extractedText && (
                <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs">
                  <div className="text-[11px] font-medium text-slate-400">
                    Texto nativo ({extractedText.pages.length} página(s))
                  </div>
                  <pre className="max-h-36 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-slate-200">
                    {extractedText.fullText || '(Sin texto embebido)'}
                  </pre>
                </div>
              )}
            </div>

            {/* Diff PDFs */}
            <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-4">
              <div className="flex items-center gap-2">
                <FileDiff className="h-4 w-4 text-fuchsia-400" />
                <h3 className="text-sm font-semibold text-white">Comparar PDFs (Diff visual)</h3>
              </div>

              {otherDocs.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Sube al menos un segundo PDF para comparar contenido línea por línea.
                </p>
              ) : (
                <form onSubmit={handleDiff} className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Documento destino para comparar"
                    value={effectiveDiffTargetId}
                    onChange={(e) => setDiffTargetId(e.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                  >
                    {otherDocs.map((other) => (
                      <option key={other.id} value={other.id}>
                        {other.title} ({other.pageCount} pág.)
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    data-testid="workbench-diff-submit"
                    disabled={busyTool === 'diff' || !effectiveDiffTargetId}
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
                  >
                    {busyTool === 'diff' ? 'Comparando...' : 'Comparar PDFs'}
                  </button>
                </form>
              )}

              {diffResult && (
                <div data-testid="workbench-diff-result" className="space-y-2">
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                      Páginas: {diffResult.leftPageCount} → {diffResult.rightPageCount}
                    </span>
                    <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-300">
                      +{diffResult.addedLines} añadidas
                    </span>
                    <span className="rounded bg-rose-500/20 px-2 py-0.5 text-rose-300">
                      -{diffResult.removedLines} eliminadas
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-400">
                      {diffResult.unchangedLines} sin cambios
                    </span>
                  </div>

                  <div className="max-h-52 overflow-auto rounded-lg border border-slate-800 bg-slate-950 font-mono text-xs">
                    {diffResult.hunks.map((hunk, idx) => (
                      <div
                        key={`hunk-${idx}`}
                        data-diff-type={hunk.type}
                        className={`px-2.5 py-1 whitespace-pre-wrap ${
                          hunk.type === 'added'
                            ? 'bg-emerald-500/15 text-emerald-200'
                            : hunk.type === 'removed'
                              ? 'bg-rose-500/15 text-rose-200'
                              : 'text-slate-400'
                        }`}
                      >
                        <span className="mr-2 select-none font-bold">
                          {hunk.type === 'added' ? '+' : hunk.type === 'removed' ? '-' : ' '}
                        </span>
                        {hunk.value}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Version History */}
          <section
            aria-label="Historial de versiones"
            data-testid="version-history-section"
            className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-indigo-400" />
                <h3 className="text-sm font-semibold text-white">
                  Historial de versiones ({versions.length})
                </h3>
              </div>
              <span className="text-xs text-slate-400">
                Cada transformación guarda una instantánea restaurable
              </span>
            </div>

            {versions.length === 0 ? (
              <p className="text-xs text-slate-500">Sin versiones registradas todavía.</p>
            ) : (
              <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-950/70">
                {versions.map((ver) => (
                  <div
                    key={ver.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-semibold text-indigo-200">
                          v{ver.versionNumber}
                        </span>
                        <span className="font-medium text-white">{ver.operation}</span>
                        <span className="text-slate-400">
                          {ver.pageCount} pág. · {formatBytes(ver.sizeBytes)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {formatDate(ver.createdAt)}
                        {ver.note ? ` · ${ver.note}` : ''}
                      </div>
                    </div>

                    <button
                      type="button"
                      data-testid={`version-restore-btn-${ver.id}`}
                      disabled={busyTool === `restore-${ver.id}`}
                      onClick={() =>
                        void runTool(`restore-${ver.id}`, () => onRestoreVersion(ver.id))
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-indigo-500 hover:bg-indigo-600 hover:text-white disabled:opacity-40"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Restaurar</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
