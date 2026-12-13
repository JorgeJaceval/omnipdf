import { OMNIPDF_APP_NAME, OMNIPDF_VERSION } from '@omnipdf/shared';

export function App() {
  return (
    <main className="min-h-screen flex items-center justify-center p-8">
      <div className="max-w-lg text-center space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">{OMNIPDF_APP_NAME}</h1>
        <p className="text-slate-400">v{OMNIPDF_VERSION} — Plataforma todo-en-uno para PDFs</p>
      </div>
    </main>
  );
}
